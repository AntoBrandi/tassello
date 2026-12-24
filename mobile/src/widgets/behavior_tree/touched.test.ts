import assert from 'node:assert/strict';
import { test } from 'node:test';

import { touchedAt } from './touched.ts';

const boxes = new Map([
  [0, { x: 100, y: 0, width: 100, height: 40 }],
  [1, { x: 100, y: 86, width: 100, height: 40 }],
]);
const folds = (node: number) => node === 0;
const at = (x: number, y: number, zoom = 1, vertical = true) => touchedAt(boxes, folds, { x, y }, zoom, vertical);

test('a node, its fold’s mark, or nothing', () => {
  assert.deepEqual(at(150, 20), { node: 0, fold: false }, 'its middle');
  assert.deepEqual(at(150, 38), { node: 0, fold: true });
  assert.deepEqual(at(110, 38), { node: 0, fold: false });
  assert.deepEqual(at(150, 60), { node: 0, fold: true }, 'under it');
  assert.deepEqual(at(150, 90), { node: 1, fold: false });
  // Without children
  assert.deepEqual(at(150, 125), { node: 1, fold: false });
  assert.equal(at(150, 140), null);
  assert.equal(at(20, 20), null);
});

test('zoomed out, the mark is as easy to touch, and the node still is', () => {
  assert.deepEqual(at(150, 20, 0.4), { node: 0, fold: false });
  assert.deepEqual(at(150, 80, 0.4), { node: 0, fold: true });
});

test('left to right, the mark is beside its node', () => {
  assert.deepEqual(at(215, 20, 1, false), { node: 0, fold: true });
  assert.deepEqual(at(150, 38, 1, false), { node: 0, fold: false });
});
