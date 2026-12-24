import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fitLayer, worldToCanvas, zoomView } from './scene.ts';

const info = {
  frameId: 'map',
  resolution: 0.05,
  width: 400,
  height: 200,
  originX: -10,
  originY: -5,
  originYaw: 0,
  known: { x: 100, y: 50, width: 200, height: 100 },
};
const HERE = { x: 0, y: 0, yaw: 0 };
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual}, not ${expected}`);

test('a map is fitted to what is known of it, wherever its frame is', () => {
  // 10 m by 5 m around the origin
  const view = fitLayer({ info }, HERE, 400, 400);
  near(view.x, 0);
  near(view.y, 0);
  near(view.scale, 0.94 * 40);
  const turned = fitLayer({ info }, { x: 3, y: 4, yaw: Math.PI / 2 }, 400, 400);
  near(turned.x, 3);
  near(turned.y, 4);
  near(turned.scale, 0.94 * 40);
});

test('zooming keeps what is under the finger', () => {
  const view = { x: 2, y: -1, scale: 40 };
  const finger = { x: 300, y: 50 };
  const before = worldToCanvas(view, 400, 300).inverse().apply(finger);
  const after = worldToCanvas(zoomView(view, finger, 2.5, 400, 300), 400, 300).inverse().apply(finger);
  near(after.x, before.x);
  near(after.y, before.y);
  assert.equal(zoomView(view, finger, 1e9, 400, 300).scale, 2000);
});
