import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FILL, Typing } from './typing.ts';

test('each change of the field is what a keyboard sends', () => {
  const typing = new Typing();
  assert.equal(typing.change(`${FILL}l`), 'l');
  assert.equal(typing.change(`${FILL}ls`), 's');
  assert.equal(typing.change(`${FILL}l`), '\x7f');
  // A word put right by the keyboard
  assert.equal(typing.change(`${FILL}echo teh`), '\x7fecho teh');
  assert.equal(typing.change(`${FILL}echo the`), '\x7f\x7fhe');
  assert.equal(typing.change(`${FILL}echo the 🤖`), ' 🤖');
  assert.equal(typing.change(`${FILL}echo the 🦾`), '\x7f🦾');
});

test('more can be deleted than was typed', () => {
  const typing = new Typing();
  let deleted = '';
  for (let i = 0; i < 200; i++) {
    deleted += typing.change(typing.text.slice(0, -1));
  }
  assert.equal(deleted, '\x7f'.repeat(200));
});

test('typed on what the field had before it was emptied', () => {
  const typing = new Typing();
  assert.equal(typing.change(`${FILL}ls`), 'ls');
  assert.equal(typing.change(`${FILL}ls\n`), '\r');
  assert.equal(typing.text, FILL);
  // The keyboard was quicker
  assert.equal(typing.change(`${FILL}ls\nx`), 'x');
  assert.equal(typing.change(`${FILL}a\n`), 'a\r');
  assert.equal(typing.change(`${FILL}a`), 'a');
  assert.equal(typing.change(`${FILL}ab`), 'b');
});
