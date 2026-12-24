import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  firstMatchFrom,
  foldLines,
  Highlighter,
  linePieces,
  linesAround,
  offsetAt,
  rangeOf,
  rowOf,
  rowPieces,
  visualColumn,
  type Match,
} from './code_view.ts';
import { tokenizeLine } from './highlight.ts';
import { lineStarts } from './text_edit.ts';

const folded = (line: string, columns: number) => foldLines([line], columns).map(({ from, to }) => line.slice(from, to));

test('a line is highlighted from where those before it end, again once they change', () => {
  const highlighter = new Highlighter();
  const lines = ['x = """', 'text', '"""', 'y = 1'];
  assert.deepEqual(highlighter.spans('python', lines, 1), [[4, 'string']]);
  assert.deepEqual(highlighter.spans('python', lines, 3), tokenizeLine('python', 'y = 1', 0).spans);
  const closed = ['x = """a"""', 'text', '"""', 'y = 1'];
  assert.deepEqual(highlighter.spans('python', closed, 1), tokenizeLine('python', 'text', 0).spans);
  assert.deepEqual(highlighter.spans('python', closed, 3), [[5, 'string']]);
  assert.deepEqual(highlighter.spans('plain', closed, 3), [[5, '']]);
  assert.deepEqual(highlighter.spans('plain', [''], 0), []);
});

test('the matches cut a line’s tokens', () => {
  // The second line of "ab\nkey: value"
  const matches: Match[] = [[0, 1], [5, 9], [10, 12]];
  assert.equal(firstMatchFrom(matches, 3), 1);
  const pieces = linePieces('key: value', 3, [[3, 'key'], [7, '']], matches, 2, 1);
  assert.deepEqual(
    pieces.map(({ at, text, token, match, current }) => [at, text, token, match, current]),
    [
      [0, 'ke', 'key', false, false],
      [2, 'y', 'key', true, false],
      [3, ': v', '', true, false],
      [6, 'a', '', false, false],
      [7, 'lu', '', true, true],
      [9, 'e', '', false, false],
    ],
  );
});

test('long lines are folded after a space, or where they reach the last column', () => {
  assert.deepEqual(folded('short', 10), ['short']);
  assert.deepEqual(folded('one two three four', 10), ['one two ', 'three four']);
  assert.deepEqual(folded('/a/very/long/path', 8), ['/a/very/', 'long/pat', 'h']);
  // A space too early leaves a row half empty
  assert.deepEqual(folded('a bcdefghijkl', 8), ['a bcdefg', 'hijkl']);
  assert.deepEqual(folded('', 8), ['']);
  assert.deepEqual(folded('one two three', Infinity), ['one two three']);
  // Tabs take four columns here, wide characters two, and are not cut
  assert.deepEqual(folded('\t\tabc', 8), ['\t\t', 'abc']);
  assert.deepEqual(folded('地図の名前', 6), ['地図の', '名前']);
  assert.deepEqual(folded('🤖🤖🤖', 4), ['🤖🤖', '🤖']);
});

test('the rows of a folded file, by line and offset', () => {
  const lines = ['ab', 'one two three four', 'z'];
  const rows = foldLines(lines, 10);
  assert.deepEqual(rows.map(({ line }) => line), [0, 1, 1, 2]);
  assert.equal(rowOf(rows, 1), 1);
  assert.equal(rowOf(rows, 1, 9), 2);
  assert.equal(rowOf(rows, 2), 3);
});

test('a row’s pieces, its tabs as spaces, and the offset at a column', () => {
  const line = 'one\ttwo three four';
  const [first, second] = foldLines([line], 10);
  const pieces = linePieces(line, 0, [[5, 'key'], [13, '']], [], -1, 0);
  assert.deepEqual(rowPieces(line, pieces, first).map(({ text, token }) => [text, token]), [
    ['one t', 'key'],
    ['wo ', ''],
  ]);
  assert.deepEqual(rowPieces(line, pieces, second).map(({ text }) => text), ['three four']);
  assert.deepEqual(rowPieces(line, pieces, second, 5).map(({ text }) => text), ['three']);
  assert.equal(visualColumn('a\tb', 2), 4);
  assert.equal(offsetAt('a\tb', { from: 0, to: 3 }, 4.2), 2);
  assert.equal(offsetAt('a\tb', { from: 0, to: 3 }, 40), 3);
  assert.equal(offsetAt(line, second, 0), second.from);
});

test('of a long file, the lines around one are edited', () => {
  const text = Array.from({ length: 100 }, (_, index) => `line ${index + 10}`).join('\n');
  const starts = lineStarts(text);
  assert.deepEqual(linesAround(starts, text.length, 50), { first: 0, last: 99 });
  const some = linesAround(starts, text.length, 50, 90);
  assert.ok(some.first < 50 && some.last > 50);
  const { from, to } = rangeOf(some, starts, text.length);
  assert.ok(to - from <= 90 && to - from > 70);
  assert.equal(text.slice(from, to).split('\n').length, some.last - some.first + 1);
  assert.equal(linesAround(starts, text.length, 0, 90).first, 0);
  assert.equal(linesAround(starts, text.length, 99, 90).last, 99);
  // One longer than that is edited whole
  assert.deepEqual(linesAround([0, 101], 102, 0, 50), { first: 0, last: 0 });
});
