// A text file as it is shown, by the page and by the phones: its lines
// highlighted, what was searched for marked in them, and, on phones, the lines
// too long folded, and the lines edited at once.

import { tokenizeLine, type Language, type Span, type Token } from './highlight.ts';

export const TAB_SIZE = 4;
// Files longer than this are not highlighted: every change would read them
// again from the line changed
const MAX_HIGHLIGHTED_LINES = 50_000;

// [start, end) in the text
export type Match = [number, number];

// The states of the lines' starts, computed up to where they were needed,
// again from the first line changed
export class Highlighter {
  private language: Language = 'plain';
  private lines: readonly string[] = [];
  private states: number[] = [0];

  // The language's line at the index, those before it read as needed
  spans(language: Language, lines: readonly string[], index: number): Span[] {
    const line = lines[index];
    if (language === 'plain' || lines.length > MAX_HIGHLIGHTED_LINES) {
      // No construct over lines
      return line ? [[line.length, '']] : [];
    }
    this.readTo(language, lines, index);
    return tokenizeLine(language, line, this.states[index]).spans;
  }

  private readTo(language: Language, lines: readonly string[], index: number): void {
    if (this.language !== language) {
      this.language = language;
      this.states = [0];
    } else if (this.lines !== lines) {
      const known = Math.min(this.lines.length, lines.length, this.states.length - 1);
      let same = 0;
      while (same < known && this.lines[same] === lines[same]) {
        same++;
      }
      this.states.length = same + 1;
    }
    this.lines = lines;
    for (let at = this.states.length - 1; at < index; at++) {
      this.states.push(tokenizeLine(language, lines[at], this.states[at]).state);
    }
  }
}

// The first match that may be on a line starting there
export function firstMatchFrom(matches: readonly Match[], start: number): number {
  let low = 0;
  let high = matches.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (matches[middle][1] <= start) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

// A part of a line drawn in one way
export interface Piece {
  // In the line
  at: number;
  text: string;
  token: Token | '';
  // Of what was searched for; current: the match gone to
  match: boolean;
  current: boolean;
}

// The line's tokens, cut where the matches start and end. start: the line's,
// in the text; first: the first match that may be on it.
export function linePieces(
  line: string,
  start: number,
  spans: readonly Span[],
  matches: readonly Match[],
  current: number,
  first: number,
): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  let match = first;
  for (const [length, token] of spans) {
    const end = at + length;
    while (at < end) {
      while (match < matches.length && matches[match][1] - start <= at) {
        match++;
      }
      const marked = match < matches.length && matches[match][0] - start <= at;
      const until = marked
        ? Math.min(end, matches[match][1] - start)
        : Math.min(end, match < matches.length ? Math.max(at + 1, matches[match][0] - start) : end);
      pieces.push({ at, text: line.slice(at, until), token, match: marked, current: marked && match === current });
      at = until;
    }
  }
  return pieces;
}

// Characters two columns wide: those of Chinese, Japanese and Korean, emoji
function widthAt(line: string, index: number): number {
  const code = line.charCodeAt(index);
  if (code < 0x1100) {
    return 1;
  }
  if (code >= 0xdc00 && code <= 0xdfff) {
    // The second half of the one before
    return 0;
  }
  return code <= 0x115f || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xdbff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe6f) || (code >= 0xff00 && code <= 0xff60)
    ? 2
    : 1;
}

function columnAfter(column: number, line: string, index: number): number {
  return line[index] === '\t' ? (Math.floor(column / TAB_SIZE) + 1) * TAB_SIZE : column + widthAt(line, index);
}

// The column of an offset into a line, tabs expanded; from: where the row
// starts, of a line folded
export function visualColumn(line: string, offset: number, from = 0): number {
  let column = 0;
  for (let index = from; index < offset && index < line.length; index++) {
    column = columnAfter(column, line, index);
  }
  return column;
}

// The offset into the line at a column of its row: the nearest between two
// characters
export function offsetAt(line: string, row: Pick<CodeRow, 'from' | 'to'>, column: number): number {
  let at = 0;
  for (let index = row.from; index < row.to; index++) {
    const next = columnAfter(at, line, index);
    if (column < (at + next) / 2) {
      return index;
    }
    at = next;
  }
  return row.to;
}

// A line, or a part of one folded
export interface CodeRow {
  line: number;
  // In the line
  from: number;
  to: number;
}

const PLAIN = /^[\x20-\x7e]*$/;

// The rows of the lines, folded after a space where there is one, else where
// they reach the last column. columns: Infinity to fold none.
export function foldLines(lines: readonly string[], columns: number): CodeRow[] {
  const rows: CodeRow[] = [];
  lines.forEach((line, number) => {
    if (columns === Infinity || (line.length <= columns && (PLAIN.test(line) || line.length * TAB_SIZE <= columns))) {
      rows.push({ line: number, from: 0, to: line.length });
      return;
    }
    let from = 0;
    let column = 0;
    // After the last space, where the line had best be folded
    let space = 0;
    for (let index = 0; index < line.length; index++) {
      const next = columnAfter(column, line, index);
      if (next > columns && index > from) {
        const at = space > from + (index - from) / 2 ? space : index;
        rows.push({ line: number, from, to: at });
        from = at;
        column = visualColumn(line, index, from);
        column = columnAfter(column, line, index);
      } else {
        column = next;
      }
      if (line[index] === ' ' || line[index] === '\t') {
        space = index + 1;
      }
    }
    rows.push({ line: number, from, to: line.length });
  });
  return rows;
}

// The row of an offset into a line
export function rowOf(rows: readonly CodeRow[], line: number, offset = 0): number {
  let low = 0;
  let high = rows.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    const row = rows[middle];
    if (row.line < line || (row.line === line && row.from <= offset)) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

// The pieces of a row, its tabs as the spaces they take
export function rowPieces(line: string, pieces: readonly Piece[], { from, to }: CodeRow, most = Infinity): Piece[] {
  const shown: Piece[] = [];
  let column = 0;
  for (const piece of pieces) {
    const start = Math.max(piece.at, from);
    const end = Math.min(piece.at + piece.text.length, to, from + most);
    if (start >= end) {
      continue;
    }
    let text = '';
    for (let index = start; index < end; index++) {
      const next = columnAfter(column, line, index);
      text += line[index] === '\t' ? ' '.repeat(next - column) : line[index];
      column = next;
    }
    shown.push({ ...piece, at: start, text });
  }
  return shown;
}

// Of a long file, the lines a phone edits at once, in characters
const MAX_EDITED = 20_000;

export interface EditedLines {
  // Both included
  first: number;
  last: number;
}

// All the lines, or those around one. starts: of the lines, in the text
export function linesAround(starts: readonly number[], length: number, line: number, most = MAX_EDITED): EditedLines {
  const last = starts.length - 1;
  if (length <= most) {
    return { first: 0, last };
  }
  const end = (index: number) => (index < last ? starts[index + 1] : length);
  const edited = { first: line, last: line };
  for (let grown = true; grown; ) {
    grown = false;
    if (edited.first > 0 && end(edited.last) - starts[edited.first - 1] <= most) {
      edited.first--;
      grown = true;
    }
    if (edited.last < last && end(edited.last + 1) - starts[edited.first] <= most) {
      edited.last++;
      grown = true;
    }
  }
  return edited;
}

// Where they are in the text, the last one's line end left out
export function rangeOf({ first, last }: EditedLines, starts: readonly number[], length: number): { from: number; to: number } {
  return { from: starts[first], to: last < starts.length - 1 ? starts[last + 1] - 1 : length };
}
