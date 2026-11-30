// A hub's robots (tassello --hub), as the page knows them: those the user's
// role reaches, and how the hub reaches each (online, refused, of another
// version), from this server's connection (HOME). On a server that is not a
// hub, none: every robot a panel names is unknown.

import { useSyncExternalStore } from 'react';

import { LOCAL_ROBOT, type RobotInfo, type RobotStatus } from '../shared/robots.ts';
import { isHub, serverHostname } from './auth.ts';
import { home, openConnections } from './connections.ts';

export interface RobotsState {
  hub: boolean;
  // The hub said which: until then, a robot is not unknown, only not known yet
  loaded: boolean;
  robots: RobotInfo[];
  statuses: ReadonlyMap<string, RobotStatus>;
}

let state: RobotsState = { hub: false, loaded: true, robots: [], statuses: new Map() };
const listeners = new Set<() => void>();
let started = false;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Once the page knows it is a hub's (loadAuth)
export function startRobots(): void {
  if (started || !isHub()) {
    return;
  }
  started = true;
  state = { hub: true, loaded: false, robots: [], statuses: new Map() };
  home().subscribeRobots((update) => {
    const before = state.statuses;
    const statuses = new Map(update.statuses.map((status) => [status.id, status]));
    state = { hub: true, loaded: true, robots: update.robots, statuses };
    // A robot reached again (its token, its version fixed): its widgets
    // connect now rather than at their next try
    for (const [id, status] of statuses) {
      if (status.state === 'online' && before.get(id)?.state !== 'online') {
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

export function useRobotsState(): RobotsState {
  return useSyncExternalStore(subscribe, robotsState);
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
