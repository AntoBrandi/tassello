// A hub's robots (tassello --hub), as the page knows them: those the user's
// role reaches, and how the hub reaches each (online, refused, of another
// version), from this server's connection (HOME). On a server that is not a
// hub, none: every robot a panel names is unknown.

import { useSyncExternalStore } from 'react';

import { LOCAL_ROBOT, type RobotInfo, type RobotStatus } from '../shared/robots.ts';
import { isHub, serverHostname } from './auth.ts';
import { home, openConnections } from './connections.ts';

// The robots, without how they are reached: what most of the page needs,
// changed only when a robot is added, removed or changed (not when it
// connects)
export interface RobotList {
  hub: boolean;
  // The hub said which: until then, a robot is not unknown, only not known yet
  loaded: boolean;
  robots: RobotInfo[];
}

export interface RobotsState extends RobotList {
  statuses: ReadonlyMap<string, RobotStatus>;
}

let list: RobotList = { hub: false, loaded: true, robots: [] };
let state: RobotsState = { ...list, statuses: new Map() };
const listeners = new Set<() => void>();
let started = false;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// The update, with what did not change as it was: the same objects, so that
// what shows them is not rendered again
function merged(update: { robots: RobotInfo[]; statuses: RobotStatus[] }): RobotsState {
  const robots = same(list.robots, update.robots) ? list.robots : update.robots;
  if (!list.loaded || robots !== list.robots) {
    list = { hub: true, loaded: true, robots };
  }
  const before = state.statuses;
  let changed = before.size !== update.statuses.length;
  const statuses = new Map<string, RobotStatus>();
  for (const status of update.statuses) {
    const previous = before.get(status.id);
    const kept = previous && same(previous, status) ? previous : status;
    changed ||= kept !== previous;
    statuses.set(status.id, kept);
  }
  return { ...list, statuses: changed ? statuses : before };
}

// Once the page knows it is a hub's (loadAuth)
export function startRobots(): void {
  if (started || !isHub()) {
    return;
  }
  started = true;
  list = { hub: true, loaded: false, robots: [] };
  state = { ...list, statuses: new Map() };
  home().subscribeRobots((update) => {
    const before = state;
    const next = merged(update);
    if (next.robots === before.robots && next.statuses === before.statuses && next.loaded === before.loaded) {
      return;
    }
    state = next;
    // A robot reached again (its token, its version fixed): its widgets
    // connect now rather than at their next try
    for (const [id, status] of next.statuses) {
      if (status.state === 'online' && before.statuses.get(id)?.state !== 'online') {
        openConnections()
          .filter((connection) => connection.target.robot === id && connection.status === 'closed')
          .forEach((connection) => connection.retry());
      }
    }
    listeners.forEach((listener) => listener());
  });
}

export function robotsState(): RobotsState {
  return state;
}

// The robots and how each is reached: rendered again when any robot connects
// or disconnects
export function useRobotsState(): RobotsState {
  return useSyncExternalStore(subscribe, robotsState);
}

// The robots only: rendered again when they change, not when they connect
export function useRobotList(): RobotList {
  return useSyncExternalStore(subscribe, () => list);
}

// How the hub reaches that robot: rendered again when that changes only
export function useRobotStatusOf(id: string): RobotStatus | null {
  return useSyncExternalStore(subscribe, () => state.statuses.get(id) ?? null);
}

let local: RobotInfo | null = null;

// This server, as a robot of a selection ('local', named after its
// hostname): the same object while the hostname is
export function localRobot(): RobotInfo {
  const name = serverHostname() || 'This server';
  if (local?.name !== name) {
    local = { id: LOCAL_ROBOT, name, tags: [], minRole: 'viewer' };
  }
  return local;
}

// A robot's name, its id if not known
export function robotName(id: string, robots: readonly RobotInfo[] = state.robots): string {
  if (id === LOCAL_ROBOT) {
    return 'This server';
  }
  return robots.find((robot) => robot.id === id)?.name ?? id;
}
