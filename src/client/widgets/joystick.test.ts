import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deadZone, knobAt, railAxis } from './joystick.ts';

test('the knob stays within the pad, along its axes', () => {
  assert.deepEqual(knobAt({ x: 0.3, y: -0.4 }, 'xy', null), { x: 0.3, y: -0.4 });
  assert.deepEqual(knobAt({ x: 3, y: 4 }, 'xy', null), { x: 0.6, y: 0.8 });
  assert.deepEqual(knobAt({ x: -3, y: 4 }, 'x', null), { x: -1, y: 0 });
  assert.deepEqual(knobAt({ x: -3, y: 0.5 }, 'y', null), { x: 0, y: 0.5 });
});

test('on rails, the axis first pushed is kept', () => {
  assert.equal(railAxis({ x: 0.02, y: 0.03 }, null), null);
  const held = railAxis({ x: 0.1, y: 0.3 }, null);
  assert.equal(held, 'y');
  assert.equal(railAxis({ x: 0.9, y: 0.1 }, held), 'y');
  assert.deepEqual(knobAt({ x: 0.9, y: 0.1 }, 'xy', held), { x: 0, y: 0.1 });
});

test('around the centre nothing moves, at the edge all of it does', () => {
  assert.equal(deadZone(0.05), 0);
  assert.equal(deadZone(-0.05), 0);
  assert.equal(deadZone(1), 1);
  assert.equal(deadZone(-1), -1);
  assert.ok(deadZone(0.1) > 0 && deadZone(0.1) < 0.03);
});
