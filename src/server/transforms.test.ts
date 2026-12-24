import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compose, HISTORY_MS, invert, TfTree, yawOf, type Transform } from './transforms.ts';

function planar(x: number, y: number, yaw: number): Transform {
  return {
    translation: { x, y, z: 0 },
    rotation: { x: 0, y: 0, z: Math.sin(yaw / 2), w: Math.cos(yaw / 2) },
  };
}

function assertPlanar(t: Transform, x: number, y: number, yaw: number): void {
  assert.ok(Math.abs(t.translation.x - x) < 1e-9, `x ${t.translation.x} != ${x}`);
  assert.ok(Math.abs(t.translation.y - y) < 1e-9, `y ${t.translation.y} != ${y}`);
  assert.ok(Math.abs(yawOf(t.rotation) - yaw) < 1e-9, `yaw ${yawOf(t.rotation)} != ${yaw}`);
}

test('compose applies the second transform in the first one', () => {
  // 1 m ahead of a frame at (1, 0) turned left is at (1, 1)
  assertPlanar(compose(planar(1, 0, Math.PI / 2), planar(1, 0, 0)), 1, 1, Math.PI / 2);
});

test('invert undoes', () => {
  const t = planar(2, -1, 0.7);
  assertPlanar(compose(t, invert(t)), 0, 0, 0);
  assertPlanar(compose(invert(t), t), 0, 0, 0);
});

test('lookup chains the transforms to the common root', () => {
  const tree = new TfTree();
  tree.set('map', 'odom', planar(1, 2, Math.PI / 2), 1000);
  tree.set('/odom', 'base_footprint', planar(1, 0, 0), 1500);
  tree.set('base_footprint', 'camera', planar(0.2, 0, 0), null);
  const robot = tree.lookup('map', 'base_footprint', 2000);
  assertPlanar(robot.transform, 1, 3, Math.PI / 2);
  // The oldest dynamic transform, map -> odom
  assert.equal(robot.ageMs, 1000);
  // Down the tree: the map's origin seen from the camera
  const map = tree.lookup('camera', '/map', 2000);
  assertPlanar(compose(robot.transform, compose(planar(0.2, 0, 0), map.transform)), 0, 0, 0);
  assert.equal(tree.lookup('camera', 'base_footprint', 2000).ageMs, 0);
});

test('lookup reports what is missing', () => {
  const tree = new TfTree();
  tree.set('odom', 'base_footprint', planar(0, 0, 0), 0);
  tree.set('map', 'other', planar(0, 0, 0), 0);
  assert.throws(() => tree.lookup('map', 'base_footprint', 0), /"map" and "base_footprint" are not connected/);
  assert.throws(() => tree.lookup('map', 'laser', 0), /Frame "laser" does not exist/);
  assertPlanar(tree.lookup('odom', 'odom', 0).transform, 0, 0, 0);
});

test('lookup at a stamp is where the frame was then', () => {
  const tree = new TfTree();
  tree.set('map', 'odom', planar(5, 0, 0), 0, 990);
  tree.set('map', 'odom', planar(5, 0, 0), 0, 2000);
  for (const [stamp, x, yaw] of [
    [1000, 0, 3.1],
    [1100, 1, -3.0831853], // 0.1 rad on, through half a turn
    [1200, 2, -2.9831853],
  ]) {
    tree.set('odom', 'base', planar(x, 0, yaw), 0, stamp);
  }
  tree.set('base', 'laser', planar(0, 0, 0), null, 7);
  const at = (stamp: number | null) => tree.lookup('map', 'laser', 0, stamp);
  assertPlanar(at(1100).transform, 6, 0, -3.0831853);
  const between = at(1050).transform;
  assert.ok(Math.abs(between.translation.x - 5.5) < 1e-9);
  assert.ok(Math.abs(Math.abs(yawOf(between.rotation)) - 3.15 + 0.0168147) < 1e-3, `${yawOf(between.rotation)}`);
  assert.equal(at(1150).behindMs, 0);
  // Not known yet, or no longer: the latest
  assertPlanar(at(1230).transform, 7, 0, -2.9831853);
  assert.equal(at(1230).behindMs, 30);
  assertPlanar(at(995).transform, 7, 0, -2.9831853);
  assertPlanar(at(null).transform, 7, 0, -2.9831853);
  assert.equal(at(null).behindMs, 0);
});

test('time going back forgets what came after', () => {
  const tree = new TfTree();
  tree.set('odom', 'base', planar(1, 0, 0), 0, 5000);
  tree.set('odom', 'base', planar(2, 0, 0), 0, 6000);
  tree.set('odom', 'base', planar(10, 0, 0), 0, 100);
  tree.set('odom', 'base', planar(20, 0, 0), 0, 200);
  assertPlanar(tree.lookup('odom', 'base', 0, 150).transform, 15, 0, 0);
});

test('only the last seconds are kept', () => {
  const tree = new TfTree();
  for (let stamp = 0; stamp <= 20_000; stamp += 100) {
    tree.set('odom', 'base', planar(stamp, 0, 0), 0, stamp);
  }
  assertPlanar(tree.lookup('odom', 'base', 0, 20_000 - HISTORY_MS + 50).transform, 20_000 - HISTORY_MS + 50, 0, 0);
  assertPlanar(tree.lookup('odom', 'base', 0, 10_000).transform, 20_000, 0, 0);
});

test('frames lists every frame with its parent, the roots too', () => {
  const tree = new TfTree();
  tree.set('/odom', 'base_footprint', planar(0, 0, 0), 500);
  tree.set('base_footprint', 'laser', planar(0.2, 0, 0), null);
  tree.set('map', 'odom', planar(0, 0, 0), 100);
  assert.deepEqual(tree.frames(), [
    { name: 'base_footprint', parent: 'odom', receivedAt: 500 },
    { name: 'laser', parent: 'base_footprint', receivedAt: null },
    { name: 'map', parent: null, receivedAt: null },
    { name: 'odom', parent: 'map', receivedAt: 100 },
  ]);
});
