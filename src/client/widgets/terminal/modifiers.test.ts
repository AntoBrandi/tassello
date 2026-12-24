import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ModifierKeys } from './modifiers.ts';

test('a modifier tapped is for the next key only, tapped twice or held it stays', () => {
  const keys = new ModifierKeys();
  keys.press('ctrl', false, 0);
  assert.equal(keys.apply('c'), '\x03');
  assert.equal(keys.apply('c'), 'c');
  // Again, too late to be twice: let go
  keys.press('ctrl', false, 1000);
  keys.press('ctrl', false, 2000);
  assert.equal(keys.states.ctrl, 'off');
  keys.press('ctrl', false, 3000);
  keys.press('ctrl', false, 3200);
  keys.press('alt', true, 3300);
  assert.equal(keys.apply('c'), '\x1b\x03');
  assert.deepEqual(keys.states, { ctrl: 'locked', alt: 'locked', shift: 'off' });
  keys.press('ctrl', false, 5000);
  assert.equal(keys.apply('c'), '\x1bc');
});

test('what they do not apply to does not use them up', () => {
  const keys = new ModifierKeys();
  let told = 0;
  const stop = keys.subscribe(() => told++);
  keys.press('ctrl', false, 0);
  // The terminal's answer to a program
  assert.equal(keys.apply('\x1b[?1;2c'), '\x1b[?1;2c');
  assert.equal(keys.held.ctrl, true);
  keys.release();
  keys.release();
  assert.equal(told, 2);
  stop();
});
