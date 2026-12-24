// A terminal of the robot (src/server/terminals.ts), for the emulator that
// shows it: xterm.js on the page, the one of phones. It outlives them: loaded
// again, reconnected, or shown again after another panel, the emulator shows
// what it was showing.

import type { StreamStatus, TerminalExit, TerminalOutput } from '../../../shared/protocol.ts';
import type { Connection } from '../../connection.ts';

// The terminal's size goes to the robot at most this often while it changes
const RESIZE_MS = 100;
// A full reset, in turn with the output before it: of ESC c, xterm forgets
// the cursor a program hid
const RESET = '\x1bc\x1b[?25h';

// Written between the output of a program and another's: the normal screen
// (not ?1049l, which would put the cursor back where it was saved last), the
// modes the old program set reset, its screen scrolled into the scrollback,
// and a line to say so
function newSession(rows: number): string {
  const modes = '\x1b[?47l\x1b[!p\x1b[?25h\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?2004l';
  return `${modes}\x1b[999;1H${'\n'.repeat(rows)}\x1b[H\x1b[2m── new session ──\x1b[0m\r\n`;
}

export interface Emulator {
  readonly cols: number;
  readonly rows: number;
  write: (data: string, done: () => void) => void;
}

export interface LinkState {
  state: StreamStatus['state'];
  // Why it could not be opened
  message: string;
  // undefined while the program runs; null: hung up
  exitCode: number | null | undefined;
  // The window's, the program's own
  title: string;
}

type Terminals = Pick<Connection, 'subscribeTerminal' | 'terminalInput' | 'resizeTerminal' | 'ackTerminal' | 'restartTerminal'>;

export class TerminalLink {
  state: LinkState = { state: 'waiting', message: '', exitCode: undefined, title: '' };
  private readonly connection: Terminals;
  // The terminal's, on the robot
  private readonly name: string;
  private readonly listeners = new Set<() => void>();
  // The subscription's, while open
  private id: number | null = null;
  // The output shown: its program, and how far it goes
  private shown: { started: number | null; offset: number | null } = { started: null, offset: null };
  // Restarted from here: the new program's output on a clean screen
  private restarting = false;
  private resizing: ReturnType<typeof setTimeout> | null = null;

  constructor(connection: Terminals, name: string) {
    this.connection = connection;
    this.name = name;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  // Until the function it returns is called. Another command or folder starts
  // it again.
  open({ command, folder }: { command: string; folder: string }, emulator: Emulator): () => void {
    this.change({ state: 'waiting', message: '' });
    const { id, unsubscribe } = this.connection.subscribeTerminal(
      { terminal: this.name, command: command.trim(), folder: folder.trim() || '~' },
      {
        status: (state, message) => this.change({ state, message }),
        output: (output) => this.write(id, output, emulator),
        exit: ({ started, exitCode }: TerminalExit) => {
          if (started === this.shown.started) {
            this.change({ exitCode });
          }
        },
        shown: () => ({ cols: emulator.cols, rows: emulator.rows, ...this.shown }),
      },
    );
    this.id = id;
    return () => {
      this.id = null;
      unsubscribe();
    };
  }

  // Typed, or pasted
  readonly send = (data: string): void => {
    if (this.id === null) {
      return;
    }
    if (this.state.exitCode === undefined) {
      this.connection.terminalInput(this.id, data);
    } else if (data === '\r') {
      // Enter starts it again
      this.restart();
    }
  };

  readonly restart = (): void => {
    if (this.id !== null && this.connection.restartTerminal(this.id)) {
      this.restarting = true;
    }
  };

  // The emulator's size changed
  resized(emulator: Emulator): void {
    this.resizing ??= setTimeout(() => {
      this.resizing = null;
      if (this.id !== null) {
        this.connection.resizeTerminal(this.id, emulator.cols, emulator.rows);
      }
    }, RESIZE_MS);
  }

  // As the program just wrote it
  readonly retitle = (title: string): void => this.change({ title });

  private write(id: number, { started, offset, reset, data, title }: TerminalOutput, emulator: Emulator): void {
    const { shown } = this;
    const another = started !== shown.started;
    let written = data;
    if (reset) {
      written = RESET + data;
    } else if (another && shown.started !== null) {
      written = (this.restarting ? RESET : newSession(emulator.rows)) + data;
    }
    if (another) {
      this.restarting = false;
      this.change({ exitCode: undefined, title: title ?? '' });
    } else if (title !== null) {
      this.change({ title });
    }
    this.shown = { started, offset };
    emulator.write(written, () => this.connection.ackTerminal(id, started, offset));
  }

  private change(part: Partial<LinkState>): void {
    this.state = { ...this.state, ...part };
    this.listeners.forEach((listener) => listener());
  }
}

// How it is, in a dot and a line: the program's title, else what runs
export function headline(
  { state, exitCode, title }: LinkState,
  { connected, command, hostname }: { connected: boolean; command: string; hostname: string },
): { tone: 'streaming' | 'idle' | 'error'; line: string } {
  if (!connected) {
    return { tone: 'idle', line: 'Reconnecting to the robot…' };
  }
  const tone = state === 'error' ? 'error' : exitCode !== undefined ? 'idle' : 'streaming';
  return { tone, line: title || command.trim() || hostname || 'Terminal' };
}

// Over it, once it stopped; null while it runs
export function ending({ state, message, exitCode }: LinkState): string | null {
  if (state === 'error') {
    return message;
  }
  return exitCode === undefined ? null : exitCode === null ? 'Ended' : `Exited with code ${exitCode}`;
}
