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
  // Closes it, once no widget retains it
  idleTimer: ReturnType<typeof setTimeout> | null;
}

const entries = new Map<string, Entry>();
// What a connection reports when the server it reaches has a problem
const errorSinks = new Set<(connection: Connection, message: string) => void>();

export const HOME_TARGET: Target = { robot: LOCAL_ROBOT, domainId: null };

// Closed after IDLE_MS unless retained meanwhile. Asked for again (a render
// that retains it in an effect, just after), it waits IDLE_MS from then.
function closeWhenIdle(key: string, entry: Entry): void {
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
  }
  entry.idleTimer = setTimeout(() => {
    entry.idleTimer = null;
    if (entry.refs === 0 && entries.get(key) === entry) {
      entries.delete(key);
      entry.connection.dispose();
    }
  }, IDLE_MS);
}

function keepOpen(entry: Entry): void {
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
    entry.idleTimer = null;
  }
}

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
    entry = { connection, refs: 0, idleTimer: null };
    entries.set(key, entry);
    connection.connect();
  }
  if (entry.refs === 0) {
    closeWhenIdle(key, entry);
  }
  return entry;
}

// This server, on its own domain: open while the page is
export function home(): Connection {
  const entry = entryOf(HOME_TARGET);
  entry.refs = Math.max(entry.refs, 1);
  keepOpen(entry);
  return entry.connection;
}

// The connection to the target, opened if not yet: closed once idle unless
// retained
export function connectionTo(target: Target): Connection {
  return entryOf(target).connection;
}

// Keeps the connection open until the returned function is called
export function retain(connection: Connection): () => void {
  const key = targetKey(connection.target);
  const entry = entries.get(key);
  if (!entry || entry.connection !== connection) {
    return () => {};
  }
  entry.refs++;
  keepOpen(entry);
  let released = false;
  return () => {
    if (!released) {
      released = true;
      entry.refs--;
      if (entry.refs === 0) {
        closeWhenIdle(key, entry);
      }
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
type Method = (...args: unknown[]) => unknown;

// A connection's methods, bound once: the same function at every read, as on
// a Connection, so that useSyncExternalStore(connection.onStatusChange, ...)
// does not subscribe again at every render
const boundMethods = new WeakMap<Connection, Map<PropertyKey, Method>>();

function boundMethod(reached: Connection, key: PropertyKey, method: Method): Method {
  let methods = boundMethods.get(reached);
  if (!methods) {
    methods = new Map();
    boundMethods.set(reached, methods);
  }
  let bound = methods.get(key);
  if (!bound) {
    bound = method.bind(reached);
    methods.set(key, bound);
  }
  return bound;
}

// The buttons' commands to this server, the rest to the shown panel's
function sendLegacy(message: { type: string }): void {
  (message.type.startsWith('command.') ? home() : shownConnection()).send(message as never);
}

export const connection: Connection = new Proxy(Object.create(Connection.prototype) as Connection, {
  get(_object, key) {
    if (key === 'send') {
      return sendLegacy;
    }
    const reached = key === 'commandState' || key === 'onCommandsChange' ? home() : shownConnection();
    const value: unknown = Reflect.get(reached, key, reached);
    return typeof value === 'function' ? boundMethod(reached, key, value as Method) : value;
  },
});
