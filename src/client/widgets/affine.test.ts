import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Affine, type Point } from './affine.ts';

const close = (actual: Point, expected: Point) =>
  assert.ok(Math.hypot(actual.x - expected.x, actual.y - expected.y) < 1e-9, `${actual.x} ${actual.y}`);

test('steps apply from the last to the first', () => {
  close(new Affine().translate(10, 0).scale(2, -2).apply({ x: 1, y: 1 }), { x: 12, y: -2 });
  close(new Affine().scale(2, -2).translate(10, 0).apply({ x: 1, y: 1 }), { x: 22, y: -2 });
  close(new Affine().translate(1, 2).rotate(Math.PI / 2).apply({ x: 3, y: 0 }), { x: 1, y: 5 });
});

test('the inverse leads back', () => {
  const m = new Affine().translate(120, 80).scale(50, -50).rotate(0.4).translate(-3, 7);
  close(m.inverse().apply(m.apply({ x: 1.5, y: -2.5 })), { x: 1.5, y: -2.5 });
  close(m.multiply(m.inverse()).apply({ x: 4, y: 5 }), { x: 4, y: 5 });
});
