import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

import type { Target } from '../shared/robots.ts';

// What the page's connections need of a browser: a location, WebSockets
class FakeWebSocket {
  static opened: FakeWebSocket[] = [];
  binaryType = 'blob';
  closed = false;
  onmessage: unknown = null;
  onclose: unknown = null;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeWebSocket.opened.push(this);
  }
  close(): void {
    this.closed = true;
  }
}
Object.assign(globalThis, { location: { protocol: 'http:', host: 'hub:8080' }, WebSocket: FakeWebSocket });

mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
const { connection, connectionTo, retain, setShownTarget } = await import('./connections.ts');

const IDLE_MS = 10_000;
let next = 0;
// A target of its own for each test
function target(): Target {
  return { robot: `tb${++next}`, domainId: null };
}

function socketOf(robot: string): FakeWebSocket {
  const socket = FakeWebSocket.opened.find((ws) => ws.url.includes(`/robots/${robot}/`));
  assert.ok(socket, `no WebSocket to ${robot}`);
  return socket;
}

test('a connection asked for but never retained closes once idle', () => {
  const t = target();
  connectionTo(t);
  mock.timers.tick(IDLE_MS - 1);
  assert.equal(socketOf(t.robot).closed, false);
  mock.timers.tick(1);
  assert.equal(socketOf(t.robot).closed, true);
});

test('a connection retained stays open, and closes once idle after its release', () => {
  const t = target();
  const release = retain(connectionTo(t));
  mock.timers.tick(IDLE_MS * 3);
  assert.equal(socketOf(t.robot).closed, false);
  release();
  mock.timers.tick(IDLE_MS);
  assert.equal(socketOf(t.robot).closed, true);
});

// A provider gets it while rendering and retains it in an effect: a
// connection idle for long, asked for again, must still be retained then
test('a connection idle for long, asked for again, is the same one and retained', () => {
  const t = target();
  const release = retain(connectionTo(t));
  release();
  mock.timers.tick(IDLE_MS - 1);
  const again = connectionTo(t);
  mock.timers.tick(IDLE_MS - 1);
  retain(again);
  mock.timers.tick(IDLE_MS * 3);
  assert.equal(socketOf(t.robot).closed, false);
  assert.equal(connectionTo(t), again);
});

test('the legacy connection gives the same method at every read', () => {
  const t = target();
  setShownTarget(t);
  assert.equal(connection.onStatusChange, connection.onStatusChange);
  assert.equal(connection.subscribeGraph, connection.subscribeGraph);
  assert.equal(connection.send, connection.send);
  setShownTarget(null);
});
