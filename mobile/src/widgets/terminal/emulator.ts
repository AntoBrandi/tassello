// The phone's terminal: xterm.js without a page (as the server keeps one of
// each, src/server/terminals.ts), what is selected in it, and what fingers do
// to it. paint.ts draws it.

import type { IBufferLine, IMarker, Terminal } from '@xterm/headless';
import headlessModule from '@xterm/headless';

import type { Emulator } from '../../../../src/client/widgets/terminal/link.ts';
import { TERMINAL_SCROLLBACK } from '../../../../src/shared/protocol.ts';

// Around a word: xterm.js's own
const SEPARATORS = new Set(' ()[]{}\',"`');
const LINK = /https?:\/\/[^\s"'<>`|\\^{}]+/g;
// A line of the program's may take as many of the screen's, when it is looked
// at for words and links
const MOST_ROWS = 40;

// line: of all those kept, from the oldest
export interface Position {
  line: number;
  column: number;
}

// To: not included
export interface Selection {
  from: Position;
  to: Position;
}

// As xterm.js names them
const BUTTON = { left: 0, wheel: 4 };
const ACTION = { up: 0, down: 1 };

// What it keeps to itself, as its views use it
interface Core {
  coreMouseService: {
    triggerMouseEvent(event: {
      col: number;
      row: number;
      x: number;
      y: number;
      button: number;
      action: number;
      ctrl: boolean;
      alt: boolean;
      shift: boolean;
    }): boolean;
  };
  coreService: { isCursorHidden: boolean };
}

const before = (a: Position, b: Position) => a.line < b.line || (a.line === b.line && a.column < b.column);

export interface EmulatorEvents {
  // Answers to the program, and what is pasted: as they are
  data: (data: string) => void;
  title: (title: string) => void;
  // Its size changed
  resized: () => void;
  // To be painted again
  changed: () => void;
}

export class PhoneEmulator implements Emulator {
  readonly terminal: Terminal;
  private readonly events: EmulatorEvents;
  // Where it began, for the finger to take it either way
  private selection: { word: Selection; at: Selection; marker: IMarker | null; line: number } | null = null;

  constructor(events: EmulatorEvents) {
    this.events = events;
    this.terminal = new headlessModule.Terminal({ scrollback: TERMINAL_SCROLLBACK, allowProposedApi: true });
    this.terminal.onData((data) => events.data(data));
    this.terminal.onTitleChange((title) => events.title(title));
    this.terminal.onWriteParsed(() => events.changed());
    this.terminal.buffer.onBufferChange(() => this.selectNone());
  }

  dispose(): void {
    this.terminal.dispose();
  }

  get cols(): number {
    return this.terminal.cols;
  }

  get rows(): number {
    return this.terminal.rows;
  }

  get cursorHidden(): boolean {
    return this.core.coreService.isCursorHidden;
  }

  write(data: string, done: () => void): void {
    this.terminal.write(data, done);
  }

  resize(cols: number, rows: number): void {
    const [width, height] = [Math.max(2, cols), Math.max(1, rows)];
    if (width !== this.cols || height !== this.rows) {
      if (width !== this.cols) {
        // Its lines are others then
        this.selectNone();
      }
      this.terminal.resize(width, height);
      this.events.resized();
      this.events.changed();
    }
  }

  // As typed: it scrolls down to the prompt
  type(data: string): void {
    this.selectNone();
    this.terminal.scrollToBottom();
    this.events.data(data);
    this.events.changed();
  }

  // The program is told that it is, if it asked: it runs none of it
  paste(text: string): void {
    const lines = text.replace(/\r?\n/g, '\r');
    // Nor of what would end the paste before its end
    this.type(this.terminal.modes.bracketedPasteMode ? `\x1b[200~${lines.replaceAll('\x1b', '')}\x1b[201~` : lines);
  }

  // By a finger: the lines kept, or the program's own (less, htop), which takes
  // a mouse's wheel or the arrow keys. false: nothing further
  scroll(lines: number, at: { column: number; row: number }): boolean {
    const { terminal } = this;
    const { active } = terminal.buffer;
    if (terminal.modes.mouseTrackingMode !== 'none') {
      for (let i = 0; i < Math.abs(lines); i++) {
        this.mouse(at, BUTTON.wheel, lines > 0 ? ACTION.down : ACTION.up);
      }
      return true;
    }
    if (active.type === 'alternate') {
      const key = `\x1b${terminal.modes.applicationCursorKeysMode ? 'O' : '['}${lines > 0 ? 'B' : 'A'}`;
      this.events.data(key.repeat(Math.abs(lines)));
      return true;
    }
    const { viewportY } = active;
    terminal.scrollLines(lines);
    this.events.changed();
    return active.viewportY !== viewportY;
  }

  // The program's, if it follows a mouse
  click(at: { column: number; row: number }): boolean {
    if (this.terminal.modes.mouseTrackingMode === 'none') {
      return false;
    }
    this.mouse(at, BUTTON.left, ACTION.down);
    this.mouse(at, BUTTON.left, ACTION.up);
    return true;
  }

  private mouse({ column, row }: { column: number; row: number }, button: number, action: number): void {
    const event = { col: column, row, x: column, y: row, button, action, ctrl: false, alt: false, shift: false };
    this.core.coreMouseService.triggerMouseEvent(event);
  }

  private get core(): Core {
    return (this.terminal as unknown as { _core: Core })._core;
  }

  // The web page whose address is there
  linkAt(position: Position): string | null {
    const { text, positions } = this.whole(position.line);
    for (const match of text.matchAll(LINK)) {
      const link = match[0].replace(/[.,;:!?)\]]+$/, '');
      const [from, to] = [positions[match.index], positions[match.index + link.length - 1]];
      if (!before(position, from) && !before(to, position)) {
        return link;
      }
    }
    return null;
  }

  // ── What is selected ──

  get selected(): Selection | null {
    const { selection } = this;
    if (!selection) {
      return null;
    }
    // The oldest lines are let go of as others come: it goes up with its own
    const { marker, line, at } = selection;
    if (!marker || marker.line === line) {
      return at;
    }
    if (marker.isDisposed) {
      this.selection = null;
      return null;
    }
    const up = (position: Position) => ({ ...position, line: position.line + marker.line - line });
    const moved = ({ from, to }: Selection) => ({ from: up(from), to: up(to) });
    this.selection = { word: moved(selection.word), at: moved(at), marker, line: marker.line };
    return this.selection.at;
  }

  selectWord(position: Position): void {
    const { text, positions } = this.whole(position.line);
    let start = positions.findIndex(({ line, column }) => line === position.line && column >= position.column);
    if (start < 0) {
      // After its end
      start = positions.length - 1;
    }
    let end = start;
    if (start >= 0 && !SEPARATORS.has(text[start])) {
      while (start > 0 && !SEPARATORS.has(text[start - 1])) {
        start--;
      }
      while (end < text.length - 1 && !SEPARATORS.has(text[end + 1])) {
        end++;
      }
    }
    const from = positions[start] ?? { ...position, column: 0 };
    const last = positions[end] ?? from;
    this.select({ from, to: { line: last.line, column: this.after(last) } });
  }

  selectAll(): void {
    const { active } = this.terminal.buffer;
    this.select({ from: { line: 0, column: 0 }, to: { line: active.baseY + active.cursorY, column: this.cols } });
  }

  private select(word: Selection): void {
    this.selection?.marker?.dispose();
    const { active } = this.terminal.buffer;
    const marker = this.terminal.registerMarker(word.from.line - active.baseY - active.cursorY) ?? null;
    this.selection = { word, at: word, marker, line: word.from.line };
    this.events.changed();
  }

  // From the word it began with
  selectTo(position: Position): void {
    if (!this.selected || !this.selection) {
      return;
    }
    const { word } = this.selection;
    const to = { line: position.line, column: this.after(position) };
    this.selection.at = before(position, word.from) ? { from: position, to: word.to } : { from: word.from, to: before(to, word.to) ? word.to : to };
    this.events.changed();
  }

  // One of its ends taken: the other stays
  grab(end: 'from' | 'to'): void {
    const { selected, selection } = this;
    if (selected && selection) {
      const stays = end === 'from' ? selected.to : selected.from;
      selection.word = { from: stays, to: stays };
    }
  }

  selectNone(): void {
    if (this.selection) {
      this.selection.marker?.dispose();
      this.selection = null;
      this.events.changed();
    }
  }

  // The lines a program wrote whole, without what the screen's width broke
  get selectedText(): string {
    const { selected } = this;
    const { active } = this.terminal.buffer;
    let text = '';
    for (let line = selected?.from.line ?? 1; line <= (selected?.to.line ?? 0); line++) {
      const row = active.getLine(line);
      const goesOn = line < selected!.to.line && active.getLine(line + 1)?.isWrapped === true;
      const [from, to] = [line === selected!.from.line ? selected!.from.column : 0, line === selected!.to.line ? selected!.to.column : this.cols];
      text += row?.translateToString(!goesOn, from, to) ?? '';
      if (line < selected!.to.line && !goesOn) {
        text += '\n';
      }
    }
    return text;
  }

  // The column after a character, which may take two
  private after({ line, column }: Position): number {
    return Math.min(this.cols, column + Math.max(1, this.terminal.buffer.active.getLine(line)?.getCell(column)?.getWidth() ?? 1));
  }

  // The program's line that one of the screen's is of, and where each of its
  // characters is
  private whole(line: number): { text: string; positions: Position[] } {
    const { active } = this.terminal.buffer;
    let first = line;
    while (first > 0 && line - first < MOST_ROWS && active.getLine(first)?.isWrapped) {
      first--;
    }
    let text = '';
    const positions: Position[] = [];
    let row: IBufferLine | undefined = active.getLine(first);
    for (let at = first; row && at - first < 2 * MOST_ROWS; ) {
      for (let column = 0; column < this.cols; column++) {
        const cell = row.getCell(column);
        if (cell && cell.getWidth() > 0) {
          const chars = cell.getChars() || ' ';
          text += chars;
          for (let i = 0; i < chars.length; i++) {
            positions.push({ line: at, column });
          }
        }
      }
      row = active.getLine(++at);
      row = row?.isWrapped ? row : undefined;
    }
    const { length } = text.trimEnd();
    return { text: text.slice(0, length), positions: positions.slice(0, length) };
  }
}
