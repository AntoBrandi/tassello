import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PictureView } from './picture_view.ts';

function shown(width: number, height: number): PictureView {
  const view = new PictureView({ width, height });
  view.resize(400, 600);
  return view;
}

test('an image is fitted, in the middle, and again when the view turns', () => {
  const view = shown(800, 400);
  assert.deepEqual(view.placed, { k: 0.5, x: 0, y: 200 });
  view.resize(600, 400);
  assert.deepEqual(view.placed, { k: 0.75, x: 0, y: 50 });
});

test('two fingers zoom what is under them, one drags it, no further than its edges', () => {
  const view = shown(800, 1200);
  view.down(1, { x: 150, y: 300 });
  view.down(2, { x: 250, y: 300 });
  view.move(2, { x: 350, y: 300 });
  // Twice as far apart, around where they are
  assert.equal(view.placed.k, 1);
  assert.deepEqual([view.placed.x, view.placed.y], [-150, -300]);
  view.up(2);
  view.move(1, { x: 140, y: 310 });
  assert.deepEqual([view.placed.x, view.placed.y], [-160, -290]);
  view.move(1, { x: 1400, y: -3000 });
  assert.deepEqual([view.placed.x, view.placed.y], [0, -600]);
  // Turned, it keeps its zoom
  view.resize(600, 400);
  assert.equal(view.placed.k, 1);
});

test('two touches show it at its size, or fitted again', () => {
  const view = shown(800, 1200);
  view.toggle({ x: 100, y: 100 });
  assert.deepEqual(view.placed, { k: 1, x: -100, y: -100 });
  view.toggle({ x: 100, y: 100 });
  assert.deepEqual(view.placed, { k: 0.5, x: 0, y: 0 });
  // A small one, larger
  const small = shown(40, 40);
  small.toggle({ x: 200, y: 300 });
  assert.equal(small.placed.k, 16);
});
