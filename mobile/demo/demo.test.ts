import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { inflateSync } from 'node:zlib';

import type { MobileHost } from '../../src/shared/mobile.ts';
import { unpackPoints } from '../../src/shared/points.ts';
import type { ClientMessage, GridInfo, PointsInfo, ServerMessage } from '../../src/shared/protocol.ts';
import { PICTURE, picture } from './camera.ts';
import { demoHost } from './index.ts';
import { PANELS } from './panels.ts';
import { Planner } from './planner.ts';
import { RADIUS, Robot } from './robot.ts';
import { BOXES, clearance, DOCK, touches, type Pose } from './world.ts';

// Seconds of its own, not waited for
const run = (robot: Robot, seconds: number, until: () => boolean = () => false) => {
  for (let t = 0; t < seconds && !until(); t += 0.05) {
    robot.step(0.05);
  }
};

test('it drives as it is told, and stops when no longer told', () => {
  const robot = new Robot();
  for (let i = 0; i < 20; i++) {
    robot.drive(0.5, 0);
    robot.step(0.05);
  }
  assert.equal(robot.linear, 0.5);
  assert.ok(robot.pose.x > DOCK.x + 0.2 && Math.abs(robot.pose.y - DOCK.y) < 1e-9);
  run(robot, 1.5);
  assert.equal(robot.linear, 0);
});

test('it goes through nothing: held against a wall, it backs off', () => {
  const robot = new Robot();
  for (let i = 0; i < 100; i++) {
    robot.drive(-0.5, 0);
    robot.step(0.05);
  }
  assert.ok(robot.blocked && !touches(robot.pose.x, robot.pose.y, RADIUS));
  const { x } = robot.pose;
  for (let i = 0; i < 20; i++) {
    robot.drive(0.5, 0);
    robot.step(0.05);
  }
  assert.ok(!robot.blocked && robot.pose.x > x + 0.1);
});

test('it goes where it is sent, through the doors, clear of everything', () => {
  const robot = new Robot();
  const said: boolean[] = [];
  robot.onArrived = (arrived) => said.push(arrived);
  for (const goal of [{ x: 11, y: 2.6, yaw: 1 }, { x: 11, y: 6.4, yaw: -2 }, { x: 1.4, y: 7.8, yaw: 0 }, DOCK] satisfies Pose[]) {
    assert.ok(robot.go(goal));
    run(robot, 90, () => {
      assert.ok(!robot.blocked, `against something at ${robot.pose.x}, ${robot.pose.y}`);
      return robot.goal === null;
    });
    assert.ok(Math.hypot(robot.pose.x - goal.x, robot.pose.y - goal.y) < 0.12, `at ${robot.pose.x}, ${robot.pose.y}`);
  }
  assert.deepEqual(said, [true, true, true, true]);
  // Taken by hand on the way
  robot.go({ x: 6, y: 2, yaw: 0 });
  robot.drive(0.1, 0);
  assert.equal(robot.goal, null);
  assert.equal(said.at(-1), false);
});

test('there is no way into things', () => {
  const planner = new Planner(RADIUS);
  assert.equal(planner.plan(DOCK, { x: 3, y: 3 }), null);
  assert.equal(planner.plan(DOCK, { x: 30, y: 3 }), null);
});

test('the lidar measures to the first thing of its height', () => {
  assert.ok(Math.abs(clearance(1, 1.2, Math.PI, 0.33, 12) - 0.65) < 1e-9);
  // Over the dock, to the wall
  assert.ok(Math.abs(clearance(1, 1.2, Math.PI, 0.5, 12) - 0.85) < 1e-9);
  assert.equal(clearance(1, 1.2, 0, 0.33, 3), 3);
});

test('the camera’s picture is a PNG of its size, of what is ahead', () => {
  const file = picture({ x: 1.2, y: 5.2, yaw: 0 });
  const view = new DataView(file.buffer);
  assert.deepEqual([view.getUint32(16), view.getUint32(20)], [PICTURE.width, PICTURE.height]);
  const at = Buffer.from(file).indexOf('IDAT');
  const pixels = inflateSync(file.subarray(at + 4, at + 4 + view.getUint32(at - 4)));
  assert.equal(pixels.length, (PICTURE.width + 1) * PICTURE.height);
  assert.ok(new Set(pixels).size > 20);
});

// ── As its widgets reach it ──

let close = () => {};
afterEach(() => close());

async function connected() {
  const host = demoHost({ robot: { name: 'Demo', address: 'demo' } } as MobileHost);
  const told: ServerMessage[] = [];
  const frames: ArrayBuffer[] = [];
  const socket = host.open('/ws', {
    opened: () => {},
    text: (text) => told.push(JSON.parse(text) as ServerMessage),
    bytes: (data) => frames.push(data),
    closed: () => {},
  });
  close = () => socket.close();
  const until = async <T>(found: () => T | undefined | false): Promise<T> => {
    for (const end = Date.now() + 3000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 10))) {
      const value = found();
      if (value) {
        return value;
      }
    }
    throw new Error('Not told');
  };
  const of = <T extends ServerMessage['type']>(type: T) => told.filter((message) => message.type === type) as Extract<ServerMessage, { type: T }>[];
  await until(() => of('hello')[0]);
  return { host, socket, told, frames, until, of, send: (message: ClientMessage) => socket.send(JSON.stringify(message)) };
}

const metaOf = (frame: ArrayBuffer) => {
  const size = new DataView(frame).getUint16(9);
  return { info: JSON.parse(Buffer.from(frame, 11, size).toString()) as unknown, data: new Uint8Array(frame, 11 + size) };
};

test('its panels are those it lists; it has no other', async () => {
  const { host } = await connected();
  const list = JSON.parse((await host.request('GET', '/api/panels', null)).body) as { id: string }[];
  assert.deepEqual(list.map(({ id }) => id), PANELS.map(({ id }) => id));
  for (const { id } of list) {
    assert.equal((JSON.parse((await host.request('GET', `/api/panels/${id}`, null)).body) as { id: string }).id, id);
  }
  assert.equal((await host.request('GET', '/api/panels/other', null)).status, 404);
  assert.equal((await host.request('DELETE', '/api/panels/drive', null)).status, 404);
});

test('a map once; pictures and scans, each once the one before was seen', async () => {
  const { send, frames, until } = await connected();
  send({ type: 'grid.subscribe', id: 1, topic: '/map', style: 'map', maxFps: 1 });
  const { info } = metaOf(await until(() => frames[0]));
  assert.equal((info as GridInfo).width * (info as GridInfo).resolution, 14);
  frames.length = 0;
  send({ type: 'points.subscribe', id: 2, kind: 'scan', topic: '/scan', fixedFrame: 'map', maxPoints: 1000, channel: 'auto', maxFps: 30 });
  const scan = metaOf(await until(() => frames[0]));
  const { pose, count } = scan.info as PointsInfo;
  assert.ok(pose && Math.abs(pose[0] - DOCK.x - 0.1) < 1e-6 && count > 300);
  const { positions } = unpackPoints(scan.data, scan.info as PointsInfo);
  // Each on the edge of something
  for (let i = 0; i < count; i++) {
    const x: number = pose[0] + positions[i * 3];
    const y: number = pose[1] + positions[i * 3 + 1];
    assert.ok(BOXES.some((box) => x > box.x - 0.03 && x < box.x + box.w + 0.03 && y > box.y - 0.03 && y < box.y + box.h + 0.03));
  }
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(frames.length, 1);
  send({ type: 'frame.ack', id: 2 });
  await until(() => frames.length === 2);
});

test('a goal is planned to, and shown until it is taken by hand', async () => {
  const { send, of, until } = await connected();
  send({ type: 'path.subscribe', id: 1, topic: '/plan' });
  send({ type: 'tf.subscribe', id: 2, targetFrame: 'map', sourceFrame: 'base_link', rate: 20 });
  await until(() => of('tf')[0]);
  assert.deepEqual(of('tf')[0].transform, DOCK);
  send({ type: 'pose', topic: '/goal_pose', covariance: false, frameId: 'map', x: 6, y: 2, yaw: 0 });
  await until(() => of('path').at(-1)!.points.length >= 4);
  assert.deepEqual(of('path').at(-1)!.points.slice(-2), [6, 2]);
  await until(() => of('tf').at(-1)!.transform!.x > DOCK.x + 0.05);
  send({ type: 'twist', topic: 'cmd_vel', stamped: false, frameId: '', linear: { x: 0.1, y: 0 }, angular: { z: 0 } });
  await until(() => of('path').at(-1)!.points.length === 0);
  assert.equal(of('tf')[0].error, null);
  send({ type: 'tf.subscribe', id: 3, targetFrame: 'map', sourceFrame: 'nowhere', rate: 20 });
  await until(() => of('tf').some(({ id, error }) => id === 3 && error));
});

test('a button sends it on a tour, and stops it', async () => {
  const { send, of, until } = await connected();
  send({ type: 'command.run', panelId: 'robot', widgetId: 'tour' });
  await until(() => of('command').some(({ state }) => state.running && /To room 1 of 4/.test(state.output)));
  send({ type: 'command.stop', panelId: 'robot', widgetId: 'tour' });
  const { state } = await until(() => of('command').find((command) => !command.state.running));
  assert.equal(state.signal, 'SIGINT');
});

test('how it is, its log and its speed', async () => {
  const { send, of, until } = await connected();
  send({ type: 'diagnostics.subscribe', id: 1, topic: '/diagnostics' });
  send({ type: 'rosout.subscribe', id: 2, topic: '/rosout' });
  send({ type: 'system.subscribe', id: 3 });
  send({ type: 'topic.monitor', id: 4, topic: '/odom', window: 50, echo: null, samples: ['twist.twist.linear.x', 'nothing.here'] });
  await until(() => of('topic.samples')[0]);
  assert.deepEqual(of('topic.samples')[0].values, [[0], [null]]);
  await until(() => of('diagnostics').length > 1 && of('rosout')[0] && of('system').some(({ sample }) => sample));
  assert.equal(of('diagnostics')[0].reset, true);
  assert.equal(of('diagnostics')[1].reset, false);
  assert.equal(of('rosout')[0].entries[0].seq, 1);
  assert.equal(of('system')[0].history!.length, 300);
});
