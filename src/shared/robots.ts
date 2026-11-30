// The robots a hub reaches (tassello --hub): other Tassello servers, each
// listed by the hub's administrators (src/server/robots.ts) and reached
// through the hub, which relays the pages' WebSocket and REST requests to
// them (src/server/hub.ts). What a panel, a widget or a status widget reaches
// is a target: a robot, or this server ('local'), and a ROS domain on it.
//
// A panel's robot is this server's, a robot's, or chosen when viewing among a
// selection of robots (its robotPicker): one panel then serves the fleet. A
// widget may name a robot and a domain of its own; one that keeps the panel's
// robot keeps its domain too, one that names another robot reaches that
// robot's own domain unless it names one.
//
// A target that names a robot the hub does not have is never replaced by
// another: what it shows would be another robot's, and what it sends would
// drive another robot.

import { roleAtLeast, type Role } from './auth.ts';
import { isDomainId } from './panel.ts';

// This server: what a panel without a robot reaches
export const LOCAL_ROBOT = 'local';
// As the panels' ids: they are in URLs (#/<panel>@<robot>, /robots/<id>/...)
export const ROBOT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const TAG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
// Every robot of the hub, in a selection
export const ALL_ROBOTS = '*';
export const MAX_SELECTION = 100;
export const MAX_TAGS = 20;

// A robot or this server
export function isRobotId(value: unknown): value is string {
  return typeof value === 'string' && ROBOT_ID_PATTERN.test(value);
}

// Where a hub relays a robot's REST API and WebSocket (src/server/hub.ts):
// '' for this server, /robots/<id> for a robot
export function robotBase(robot: string): string {
  return robot === LOCAL_ROBOT ? '' : `/robots/${encodeURIComponent(robot)}`;
}

// An id the hub's robots may have: 'local' is this server's
export function isRegistryId(value: unknown): value is string {
  return isRobotId(value) && value !== LOCAL_ROBOT;
}

// A robot as the pages know it (GET /api/robots)
export interface RobotInfo {
  id: string;
  name: string;
  tags: string[];
  // The lowest role that reaches it through the hub
  minRole: Role;
  // Its address: for administrators only
  url?: string;
}

// How the hub reaches a robot: its link (src/server/robot_link.ts)
//   online: connected
//   offline: not reached (the reason in error)
//   refused: the robot refused the hub's token
//   incompatible: it speaks another protocol (another version of Tassello)
export type RobotState = 'connecting' | 'online' | 'offline' | 'refused' | 'incompatible';

export interface RobotStatus {
  id: string;
  state: RobotState;
  // As the robot says, once reached
  hostname: string;
  version: string;
  protocol: number | null;
  // Its ROS domain, the one a target without one reaches
  domainId: number | null;
  // Whether the hub's token may run the commands of the hub's buttons there:
  // an administrator's
  commands: boolean;
  // Its plugins, by name: their versions
  plugins: Record<string, string>;
  // The hub's ports it reaches at its own 127.0.0.1, through the hub's link
  // (tassello --forward, or a plugin's ctx.forwardToRobots): error null once
  // it listens. Empty for a robot whose Tassello does not forward
  forwards: { port: number; error: string | null }[];
  error: string | null;
  // Since when (ms since the epoch, the hub's clock)
  since: number;
}

// ── Selections: '*' (every robot), '#tag', and robots' ids ─────────────────

export function isSelectionItem(value: unknown): value is string {
  return (
    value === ALL_ROBOTS ||
    (typeof value === 'string' && value.startsWith('#') && TAG_PATTERN.test(value.slice(1))) ||
    isRobotId(value)
  );
}

// A selection read from a panel or a widget's config: null if it is not one
export function sanitizeSelection(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_SELECTION || !value.every(isSelectionItem)) {
    return null;
  }
  return [...new Set(value as string[])];
}

// The robots of a selection, in its order, each once. 'local' only when named.
export function resolveSelection(selection: readonly string[], robots: readonly RobotInfo[], local?: RobotInfo): RobotInfo[] {
  const chosen = new Map<string, RobotInfo>();
  for (const item of selection) {
    if (item === ALL_ROBOTS) {
      robots.forEach((robot) => chosen.set(robot.id, robot));
    } else if (item.startsWith('#')) {
      const tag = item.slice(1);
      robots.filter((robot) => robot.tags.includes(tag)).forEach((robot) => chosen.set(robot.id, robot));
    } else if (item === LOCAL_ROBOT) {
      if (local) {
        chosen.set(LOCAL_ROBOT, local);
      }
    } else {
      const robot = robots.find((r) => r.id === item);
      if (robot) {
        chosen.set(robot.id, robot);
      }
    }
  }
  return [...chosen.values()];
}

export function selectionIncludes(selection: readonly string[], id: string, robots: readonly RobotInfo[]): boolean {
  if (id === LOCAL_ROBOT) {
    return selection.includes(LOCAL_ROBOT);
  }
  const robot = robots.find((r) => r.id === id);
  return (
    !!robot &&
    selection.some(
      (item) => item === ALL_ROBOTS || item === id || (item.startsWith('#') && robot.tags.includes(item.slice(1))),
    )
  );
}

// "All robots", "#amr", "tb3-1, tb3-2"
export function selectionLabel(selection: readonly string[], robots: readonly RobotInfo[]): string {
  return selection
    .map((item) =>
      item === ALL_ROBOTS
        ? 'All robots'
        : item.startsWith('#')
          ? item
          : item === LOCAL_ROBOT
            ? 'This server'
            : (robots.find((r) => r.id === item)?.name ?? item),
    )
    .join(', ');
}

export function robotsFor(role: Role, robots: readonly RobotInfo[]): RobotInfo[] {
  return robots.filter((robot) => roleAtLeast(role, robot.minRole));
}

// ── Targets ────────────────────────────────────────────────────────────────

// A robot ('local': this server) and a ROS domain on it (null: its own)
export interface Target {
  robot: string;
  domainId: number | null;
}

export function targetKey(target: Target): string {
  return `${target.robot}@${target.domainId ?? ''}`;
}

// A key of what a widget keeps (its session, its bookmarks, its terminal),
// apart for each robot ('robot'), or each robot and ROS domain ('target'):
// "<base>@tb1", "<base>@tb1:3", "<base>@local:3". This server on its own
// domain keeps the base: the key of before hubs.
export function scopedKey(base: string, target: Target, by: 'robot' | 'target'): string {
  const domain = by === 'target' && target.domainId !== null ? `:${target.domainId}` : '';
  return target.robot === LOCAL_ROBOT && !domain ? base : `${base}@${target.robot}${domain}`;
}

// A target on its robot's own ROS domain, named or not, is the same: said as
// its own (null), so that both are one connection. ownDomainId: the robot's
// now, null if not known.
export function ownDomainTarget(target: Target, ownDomainId: number | null): Target {
  return target.domainId !== null && target.domainId === ownDomainId ? { robot: target.robot, domainId: null } : target;
}

export function sameTarget(a: Target, b: Target): boolean {
  return a.robot === b.robot && a.domainId === b.domainId;
}

// What a panel, a widget or a status widget says it reaches
export interface TargetFields {
  robot?: string;
  domainId?: number;
}

export interface PanelTargetFields extends TargetFields {
  // The robot chosen when viewing, among these; robot: the one shown until
  // another is chosen
  robotPicker?: string[];
}

export type TargetResolution =
  | { kind: 'target'; target: Target }
  // A robot the hub does not have (or that this user's role does not reach,
  // or any robot when the server is not a hub), or one the panel's picker
  // does not offer
  | { kind: 'unknown'; robot: string; reason: string }
  // A panel whose robot is chosen when viewing, none chosen yet
  | { kind: 'unpicked'; among: string[] };

function knownRobot(id: string, robots: readonly RobotInfo[]): boolean {
  return id === LOCAL_ROBOT || robots.some((robot) => robot.id === id);
}

function unknown(robot: string, robots: readonly RobotInfo[]): TargetResolution {
  return {
    kind: 'unknown',
    robot,
    reason: robots.length === 0 ? `Unknown robot “${robot}”: this server reaches no robots` : `Unknown robot “${robot}”`,
  };
}

// The robot a panel shows: its own, or the one picked among its picker's
// (picked: from the URL, null if none)
export function panelRobot(panel: PanelTargetFields, picked: string | null, robots: readonly RobotInfo[]): TargetResolution {
  const domainId = panel.domainId ?? null;
  if (panel.robotPicker) {
    const among = panel.robotPicker;
    const choice = picked ?? panel.robot ?? null;
    if (choice === null) {
      return { kind: 'unpicked', among };
    }
    if (!selectionIncludes(among, choice, robots)) {
      return knownRobot(choice, robots)
        ? { kind: 'unknown', robot: choice, reason: `“${choice}” is not one of this panel’s robots` }
        : unknown(choice, robots);
    }
    return { kind: 'target', target: { robot: choice, domainId } };
  }
  const robot = panel.robot ?? LOCAL_ROBOT;
  return knownRobot(robot, robots) ? { kind: 'target', target: { robot, domainId } } : unknown(robot, robots);
}

// What an instance (a widget, a status widget) of the panel reaches; null:
// the panel itself
export function resolveTarget(
  panel: PanelTargetFields,
  picked: string | null,
  instance: TargetFields | null,
  robots: readonly RobotInfo[],
): TargetResolution {
  if (instance?.robot !== undefined) {
    return knownRobot(instance.robot, robots)
      ? { kind: 'target', target: { robot: instance.robot, domainId: instance.domainId ?? null } }
      : unknown(instance.robot, robots);
  }
  const resolution = panelRobot(panel, picked, robots);
  if (resolution.kind !== 'target' || instance?.domainId === undefined) {
    return resolution;
  }
  return { kind: 'target', target: { robot: resolution.target.robot, domainId: instance.domainId } };
}

// ── Who may reach which target ────────────────────────────────────────────

// A target a panel's widgets reach: a robot's, or one of a picker's
export type PanelUse =
  | { robot: string; domainId: number | null }
  | { among: string[]; domainId: number | null };

// The targets of a panel and of its widgets and status widgets
export function panelUses(panel: PanelTargetFields & { widgets: TargetFields[]; statusBar?: TargetFields[] }): PanelUse[] {
  const own = (domainId: number | null): PanelUse =>
    panel.robotPicker ? { among: panel.robotPicker, domainId } : { robot: panel.robot ?? LOCAL_ROBOT, domainId };
  const uses: PanelUse[] = [own(panel.domainId ?? null)];
  for (const instance of [...panel.widgets, ...(panel.statusBar ?? [])]) {
    if (instance.robot !== undefined) {
      uses.push({ robot: instance.robot, domainId: instance.domainId ?? null });
    } else if (instance.domainId !== undefined) {
      uses.push(own(instance.domainId));
    }
  }
  return uses;
}

export function usesTarget(use: PanelUse, target: Target, robots: readonly RobotInfo[]): boolean {
  if (use.domainId !== target.domainId) {
    return false;
  }
  return 'robot' in use ? use.robot === target.robot : selectionIncludes(use.among, target.robot, robots);
}

export function isTarget(value: unknown): value is Target {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { robot, domainId } = value as Record<string, unknown>;
  return isRobotId(robot) && (domainId === null || isDomainId(domainId));
}
