import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PhoneEmulator } from './emulator.ts';

function shown(cols = 20, rows = 5) {
  const sent: string[] = [];
  const titles: string[] = [];
  const emulator = new PhoneEmulator({ data: (data) => sent.push(data), title: (title) => titles.push(title), resized: () => {}, changed: () => {} });
  emulator.resize(cols, rows);
  const write = (data: string) => new Promise<void>((done) => emulator.write(data, done));
  return { emulator, write, sent, titles };
}

test('a word is selected, whole where the screen broke it, and copied so', async () => {
  const { emulator, write } = shown();
  await write('$ cat /etc/ros/humble/setup.bash 2>&1\r\nnext');
  emulator.selectWord({ line: 1, column: 3 });
  assert.equal(emulator.selectedText, '/etc/ros/humble/setup.bash');
  assert.deepEqual(emulator.selected, { from: { line: 0, column: 6 }, to: { line: 1, column: 12 } });
  // To the line after, then back before the word
  emulator.selectTo({ line: 2, column: 1 });
  assert.equal(emulator.selectedText, '/etc/ros/humble/setup.bash 2>&1\nne');
  emulator.selectTo({ line: 0, column: 2 });
  assert.equal(emulator.selectedText, 'cat /etc/ros/humble/setup.bash');
  // One end taken: past the other, too
  emulator.grab('to');
  emulator.selectTo({ line: 0, column: 0 });
  assert.equal(emulator.selectedText, '$ ');
  emulator.selectNone();
  assert.equal(emulator.selected, null);
  assert.equal(emulator.selectedText, '');
});

test('after the end of a line, its last word; on an empty one, nothing', async () => {
  const { emulator, write } = shown();
  await write('ls -la\r\n\r\n机器人 ok');
  emulator.selectWord({ line: 0, column: 15 });
  assert.equal(emulator.selectedText, '-la');
  emulator.selectWord({ line: 1, column: 4 });
  assert.equal(emulator.selectedText, '');
  emulator.selectWord({ line: 2, column: 2 });
  assert.deepEqual(emulator.selected, { from: { line: 2, column: 0 }, to: { line: 2, column: 6 } });
  assert.equal(emulator.selectedText, '机器人');
  emulator.selectAll();
  assert.equal(emulator.selectedText, 'ls -la\n\n机器人 ok');
});

test('what is selected goes up with its lines, and away with them', async () => {
  const { emulator, write } = shown(20, 5);
  await write('first\r\nsecond\r\n');
  emulator.selectWord({ line: 1, column: 0 });
  // All those kept: 2000, and the screen
  await write('x\r\n'.repeat(2003));
  assert.equal(emulator.selected?.from.line, 0);
  assert.equal(emulator.selectedText, 'second');
  await write('x\r\n');
  assert.equal(emulator.selected, null);
});

test('a keyboard that comes leaves what is selected; a phone turned does not', async () => {
  const { emulator, write } = shown(20, 5);
  await write('first\r\nsecond\r\nthird\r\nfourth\r\n$ ');
  emulator.selectWord({ line: 1, column: 0 });
  emulator.resize(20, 2);
  assert.equal(emulator.selectedText, 'second');
  emulator.resize(20, 5);
  assert.equal(emulator.selectedText, 'second');
  emulator.resize(30, 5);
  assert.equal(emulator.selected, null);
});

test('links are found, over two lines too', async () => {
  const { emulator, write } = shown();
  await write('see (https://docs.ros.org/en/humble).');
  assert.equal(emulator.linkAt({ line: 0, column: 6 }), 'https://docs.ros.org/en/humble');
  assert.equal(emulator.linkAt({ line: 1, column: 14 }), 'https://docs.ros.org/en/humble');
  assert.equal(emulator.linkAt({ line: 1, column: 15 }), null);
  assert.equal(emulator.linkAt({ line: 0, column: 1 }), null);
});

test('scrolling: the lines kept, the arrows of a full screen, the wheel it follows', async () => {
  const { emulator, write, sent } = shown();
  const at = { column: 3, row: 1 };
  await write('line\r\n'.repeat(10));
  assert.equal(emulator.scroll(-2, at), true);
  assert.equal(emulator.terminal.buffer.active.viewportY, 4);
  assert.equal(emulator.scroll(-20, at), true);
  assert.equal(emulator.scroll(-1, at), false);
  emulator.type('a');
  assert.equal(emulator.terminal.buffer.active.viewportY, 6);
  assert.equal(emulator.click(at), false);
  await write('\x1b[?1049h');
  emulator.scroll(2, at);
  await write('\x1b[?1h');
  emulator.scroll(-1, at);
  await write('\x1b[?1000h\x1b[?1006h');
  emulator.scroll(-1, at);
  assert.equal(emulator.click(at), true);
  assert.deepEqual(sent, ['a', '\x1b[B\x1b[B', '\x1bOA', '\x1b[<64;4;2M', '\x1b[<0;4;2M', '\x1b[<0;4;2m']);
});

test('pasted: as such for the programs that ask, which cannot be left from inside', async () => {
  const { emulator, write, sent, titles } = shown();
  emulator.paste('one\ntwo');
  await write('\x1b[?2004h\x1b]2;mine\x07');
  emulator.paste('one\r\ntwo\x1b[201~');
  assert.deepEqual(sent, ['one\rtwo', '\x1b[200~one\rtwo[201~\x1b[201~']);
  assert.deepEqual(titles, ['mine']);
  assert.equal(emulator.cursorHidden, false);
  await write('\x1b[?25l');
  assert.equal(emulator.cursorHidden, true);
});
