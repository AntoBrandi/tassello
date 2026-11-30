import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fieldValue, formatValue } from './model.ts';

test('a column reads a field of the latest message', () => {
  const message = { percentage: 0.8251, twist: { linear: { x: 0.5 } }, effort: [1, 2, 3], status: [{ values: [{ value: 'ok' }] }] };
  assert.equal(fieldValue(message, 'percentage'), 0.8251);
  assert.equal(fieldValue(message, 'twist.linear.x'), 0.5);
  assert.equal(fieldValue(message, 'effort[2]'), 3);
  assert.equal(fieldValue(message, 'status[0].values[0].value'), 'ok');
  assert.equal(fieldValue(message, 'missing.field'), undefined);
  assert.equal(fieldValue(null, 'percentage'), undefined);
});

test('a cell shows a value short', () => {
  assert.equal(formatValue(0.8251), '0.825');
  assert.equal(formatValue(12.3456), '12.35');
  assert.equal(formatValue(42), '42');
  assert.equal(formatValue(undefined), '–');
  assert.equal(formatValue(true), 'true');
  assert.equal(formatValue('a'.repeat(50)).length, 40);
  assert.equal(formatValue([1, 2]), '[1,2]');
});
