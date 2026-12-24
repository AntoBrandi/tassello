import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { TerminalHandlers } from '../../connection.ts';
import { ending, headline, TerminalLink } from './link.ts';

function opened() {
  const calls: unknown[][] = [];
  let handlers!: TerminalHandlers;
  let written = '';
  const log =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      return true;
    };
  const link = new TerminalLink(
    {
      subscribeTerminal: (options, given) => {
        calls.push(['open', options]);
        handlers = given;
        return { id: 7, unsubscribe: () => void calls.push(['close']) };
      },
      terminalInput: log('input'),
      resizeTerminal: log('resize'),
      ackTerminal: log('ack'),
      restartTerminal: log('restart'),
    },
    'mine',
  );
  const emulator = {
    cols: 80,
    rows: 24,
    write: (data: string, done: () => void) => {
      written = data;
      done();
    },
  };
  const close = link.open({ command: ' htop ', folder: ' ' }, emulator);
  const output = (started: number, offset: number, data: string, more: { reset?: boolean; title?: string } = {}) => {
    handlers.output({ type: 'terminal.output', id: 7, started, offset, data, reset: false, title: null, ...more });
    return written;
  };
  return { calls, link, emulator, close, output, handlers: () => handlers };
}

test('its output is written, and told so; opened again, it goes on from there', () => {
  const { calls, link, output, handlers, close } = opened();
  assert.deepEqual(calls.shift(), ['open', { terminal: 'mine', command: 'htop', folder: '~' }]);
  assert.deepEqual(handlers().shown(), { cols: 80, rows: 24, started: null, offset: null });
  assert.equal(output(100, 5, 'hello', { title: 'shell' }), 'hello');
  assert.deepEqual(calls.shift(), ['ack', 7, 100, 5]);
  assert.deepEqual(handlers().shown(), { cols: 80, rows: 24, started: 100, offset: 5 });
  assert.equal(link.state.title, 'shell');
  // Of the same program: its title stays
  assert.equal(output(100, 9, 'all of it', { reset: true }), '\x1bc\x1b[?25hall of it');
  assert.equal(link.state.title, 'shell');
  close();
  link.send('lost');
  assert.deepEqual(calls.at(-1), ['close']);
});

test('another program follows a line that says so, or starts on a clean screen', () => {
  const { link, output, handlers } = opened();
  output(100, 5, 'hello', { title: 'shell' });
  handlers().exit({ type: 'terminal.exit', id: 7, started: 99, exitCode: 1 });
  assert.equal(ending(link.state), null);
  handlers().exit({ type: 'terminal.exit', id: 7, started: 100, exitCode: 130 });
  assert.equal(ending(link.state), 'Exited with code 130');
  assert.match(output(200, 1, '$'), /── new session ──\x1b\[0m\r\n\$$/);
  assert.equal(ending(link.state), null);
  assert.equal(link.state.title, '');
  link.restart();
  assert.equal(output(300, 1, '$'), '\x1bc\x1b[?25h$');
});

test('once it ended, only Enter is heard: it starts it again', () => {
  const { calls, link, output, handlers } = opened();
  output(100, 1, '$');
  link.send('ls\r');
  assert.deepEqual(calls.at(-1), ['input', 7, 'ls\r']);
  handlers().exit({ type: 'terminal.exit', id: 7, started: 100, exitCode: null });
  assert.equal(ending(link.state), 'Ended');
  const { length } = calls;
  link.send('a');
  assert.equal(calls.length, length);
  link.send('\r');
  assert.deepEqual(calls.at(-1), ['restart', 7]);
});

test('its size is told once it settles', async () => {
  const { calls, link, emulator } = opened();
  link.resized(emulator);
  emulator.cols = 40;
  link.resized(emulator);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.deepEqual(
    calls.filter(([name]) => name === 'resize'),
    [['resize', 7, 40, 24]],
  );
});

test('how it is, in a line', () => {
  const { link, handlers } = opened();
  const about = { connected: true, command: '', hostname: 'robot' };
  assert.deepEqual(headline(link.state, about), { tone: 'streaming', line: 'robot' });
  assert.deepEqual(headline(link.state, { ...about, command: ' htop ' }), { tone: 'streaming', line: 'htop' });
  assert.equal(headline(link.state, { ...about, connected: false }).tone, 'idle');
  handlers().status('error', 'no such folder');
  assert.equal(headline(link.state, about).tone, 'error');
  assert.equal(ending(link.state), 'no such folder');
});
