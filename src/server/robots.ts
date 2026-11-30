// The robots a hub reaches (tassello --hub): other Tassello servers, each with
// the access token it gave the hub (tokens.ts), in robots.json next to the
// users (0600: the tokens are as good as a password).
//
//   {"version": 1, "robots": [{"id": "tb3-1", "name": "TurtleBot 1",
//     "url": "https://10.0.0.21:8080", "tags": ["amr"], "minRole": "viewer",
//     "token": "tsl_…", "fingerprint": null, "added": "<ISO>"}]}
//
// fingerprint: the SHA-256 of the robot's certificate, pinned when it was
// added, for a robot whose certificate no authority vouches for (its own,
// mkcert's): the hub sends its token to that certificate only.

import { isRole, type Role } from '../shared/auth.ts';
import {
  isRegistryId,
  MAX_TAGS,
  TAG_PATTERN,
  type RobotInfo,
} from '../shared/robots.ts';
import { JsonStore } from './json_store.ts';
import { HttpError } from './panels.ts';

export interface StoredRobot {
  id: string;
  name: string;
  // Its origin: http(s)://host:port
  url: string;
  tags: string[];
  minRole: Role;
  token: string;
  fingerprint: string | null;
  added: string;
}

export const FINGERPRINT_PATTERN = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export function checkRobotId(value: unknown): string {
  if (!isRegistryId(value)) {
    throw new HttpError(400, 'A robot’s id is 1 to 64 lowercase letters, digits, - and _, not "local"');
  }
  return value;
}

export function checkRobotName(value: unknown, id: string): string {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (name.length > 100) {
    throw new HttpError(400, 'A robot’s name is at most 100 characters');
  }
  return name || id;
}

// Its origin, from what was typed: 10.0.0.21:8080, http://robot.local:8080/
export function checkRobotUrl(value: unknown): string {
  let text = typeof value === 'string' ? value.trim() : '';
  if (text && !/^[a-z]+:\/\//i.test(text)) {
    text = `http://${text}`;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new HttpError(400, 'A robot’s address is http(s)://<host>:<port>, e.g. https://10.0.0.21:8080');
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password || !url.hostname) {
    throw new HttpError(400, 'A robot’s address is http(s)://<host>:<port>, e.g. https://10.0.0.21:8080');
  }
  return url.origin;
}

export function checkTags(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  const tags = (Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\s,]+/) : null)
    ?.map((tag) => (typeof tag === 'string' ? tag.trim().replace(/^#/, '').toLowerCase() : ''))
    .filter(Boolean);
  if (!tags || tags.length > MAX_TAGS || !tags.every((tag) => TAG_PATTERN.test(tag))) {
    throw new HttpError(400, `Tags are at most ${MAX_TAGS} words of lowercase letters, digits, - and _`);
  }
  return [...new Set(tags)];
}

export function checkMinRole(value: unknown): Role {
  if (value === undefined || value === null) {
    return 'viewer';
  }
  if (!isRole(value)) {
    throw new HttpError(400, 'minRole must be viewer, operator or admin');
  }
  return value;
}

function readRobot(value: unknown): StoredRobot | null {
  const robot = value as Partial<StoredRobot> | null;
  if (!robot || !isRegistryId(robot.id) || typeof robot.token !== 'string' || !robot.token) {
    return null;
  }
  try {
    return {
      id: robot.id,
      name: checkRobotName(robot.name, robot.id),
      url: checkRobotUrl(robot.url),
      tags: checkTags(robot.tags),
      minRole: checkMinRole(robot.minRole),
      token: robot.token,
      fingerprint: typeof robot.fingerprint === 'string' && FINGERPRINT_PATTERN.test(robot.fingerprint) ? robot.fingerprint : null,
      added: typeof robot.added === 'string' ? robot.added : new Date(0).toISOString(),
    };
  } catch {
    return null;
  }
}

// As a page sees it: its address for administrators only, its token never
export function robotInfo(robot: StoredRobot, admin: boolean): RobotInfo {
  return {
    id: robot.id,
    name: robot.name,
    tags: robot.tags,
    minRole: robot.minRole,
    ...(admin && { url: robot.url }),
  };
}

export interface RobotChanges {
  name?: unknown;
  tags?: unknown;
  minRole?: unknown;
}

// Emits 'changed' (robot id) when a robot is added, changed or removed, here
// or by the command line
export class RobotStore extends JsonStore<StoredRobot> {
  constructor(file: string) {
    super({ file, field: 'robots', read: readRobot, key: (robot) => robot.id });
  }

  sorted(): StoredRobot[] {
    return this.list().sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  add(robot: StoredRobot): Promise<StoredRobot> {
    return this.change((robots) => {
      if (robots.has(robot.id)) {
        throw new HttpError(409, `A robot of id ${robot.id} exists already`);
      }
      robots.set(robot.id, robot);
      return robot;
    });
  }

  update(id: string, changes: RobotChanges): Promise<StoredRobot> {
    return this.change((robots) => {
      const robot = robots.get(id);
      if (!robot) {
        throw new HttpError(404, `No robot ${id}`);
      }
      const changed: StoredRobot = {
        ...robot,
        ...(changes.name !== undefined && { name: checkRobotName(changes.name, id) }),
        ...(changes.tags !== undefined && { tags: checkTags(changes.tags) }),
        ...(changes.minRole !== undefined && { minRole: checkMinRole(changes.minRole) }),
      };
      robots.set(id, changed);
      return changed;
    });
  }

  remove(id: string): Promise<StoredRobot | null> {
    return this.change((robots) => {
      const robot = robots.get(id) ?? null;
      robots.delete(id);
      return robot;
    });
  }
}
