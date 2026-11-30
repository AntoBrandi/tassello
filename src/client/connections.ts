// The page's connections (connection.ts): one per target, a robot ('local':
// this server) and a ROS domain on it, shared by every widget reaching it,
// opened when one first does and closed a while after the last stopped (a
// panel shown again soon finds it open).
//
// HOME, this server on its own domain, stays open while the page is: the
// panels' changes come through it, the buttons' commands and their states,
// and a hub's robots (robots.ts).

import { LOCAL_ROBOT, targetKey, type Target } from '../shared/robots.ts';
import { Connection } from './connection.ts';

// After the last widget left, before closing
const IDLE_MS = 10_000;

interface Entry {
  connection: Connection;
  refs: number;
  idleSince: number;
}

const entries = new Map<string, Entry>();
let sweeper: ReturnType<typeof setInterval> | null = null;
// What a connection reports when the server it reaches has a problem
const errorSinks = new Set<(connection: Connection, message: string) => void>();

export const HOME_TARGET: Target = { robot: LOCAL_ROBOT, domainId: null };

function entryOf(target: Target): Entry {
  const key = targetKey(target);
  let entry = entries.get(key);
  if (!entry) {
    const connection = new Connection({ robot: target.robot, domainId: target.domainId });
    connection.onServerMessage((message) => {
      if (message.type === 'error') {
        errorSinks.forEach((sink) => sink(connection, message.message));
      }
    });
    entry = { connection, refs: 0, idleSince: Date.now() };
    entries.set(key, entry);
    connection.connect();
    sweeper ??= setInterval(sweep, IDLE_MS / 2);
  }
  return entry;
}

function sweep(): void {
  const now = Date.now();
  for (const [key, entry] of entries) {
    if (entry.refs === 0 && now - entry.idleSince > IDLE_MS && key !== targetKey(HOME_TARGET)) {
      entries.delete(key);
      entry.connection.dispose();
    }
  }
}

// This server, on its own domain: open while the page is
export function home(): Connection {
  const entry = entryOf(HOME_TARGET);
  entry.refs = Math.max(entry.refs, 1);
  return entry.connection;
}

// The connection to the target, opened if not yet: closed once idle unless
// retained
export function connectionTo(target: Target): Connection {
  return entryOf(target).connection;
}

// Keeps the connection open until the returned function is called
export function retain(connection: Connection): () => void {
  const entry = entries.get(targetKey(connection.target));
  if (!entry || entry.connection !== connection) {
    return () => {};
  }
  entry.refs++;
  let released = false;
  return () => {
    if (!released) {
      released = true;
      entry.refs--;
      entry.idleSince = Date.now();
    }
  };
}

export function openConnections(): Connection[] {
  return [...entries.values()].map((entry) => entry.connection);
}

// Errors the servers report (the robots' too); returns what stops it
export function onConnectionError(sink: (connection: Connection, message: string) => void): () => void {
  errorSinks.add(sink);
  return () => errorSinks.delete(sink);
}

// What the panel shown reaches: what the plugins' widgets of before (the SDK's
// connection) reach
let shown: Target = HOME_TARGET;

export function setShownTarget(target: Target | null): void {
  shown = target ?? HOME_TARGET;
}

export function shownConnection(): Connection {
  return connectionTo(shown);
}

// The connection of the plugins' widgets of before, which import it rather
// than ask for theirs (useConnection()): the shown panel's; the buttons'
// commands and their states, this server's, which runs them
export const connection: Connection = new Proxy(Object.create(Connection.prototype) as Connection, {
  get(_object, key) {
    if (key === 'send') {
      return (message: { type: string }) =>
        (message.type.startsWith('command.') ? home() : shownConnection()).send(message as never);
    }
    const reached = key === 'commandState' || key === 'onCommandsChange' ? home() : shownConnection();
    const value: unknown = Reflect.get(reached, key, reached);
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(reached) : value;
  },
});
