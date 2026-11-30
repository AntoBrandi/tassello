// The commands this server runs in bash, by key, at most one at a time per
// key: its panels' buttons' (commands.ts), and those a hub runs for its own
// buttons (hub_link.ts). Each runs in a process group of its own, so that
// stopping it reaches everything it started, with its output's tail kept.

import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import os from 'node:os';

import type { RunState } from '../shared/protocol.ts';
import { errorMessage, stripAnsi, type Logger } from './util.ts';

// Characters of output kept, the latest
const OUTPUT_LIMIT = 8000;
// While a command runs, its output is told at most this often
const OUTPUT_PERIOD_MS = 250;
// Stopping sends SIGINT, which ros2 launch & co. handle like Ctrl+C, then
// SIGTERM and SIGKILL to what still runs after this long each
const STOP_ESCALATION_MS = 5000;
// Finished runs kept, the latest, for the pages that connect later
const MAX_STATES = 2000;

// The state of key as the latest of states, the oldest dropped over
// MAX_STATES but those kept (still running)
export function setLatest<T>(states: Map<string, T>, key: string, state: T, kept: (key: string, state: T) => boolean): void {
  states.delete(key);
  states.set(key, state);
  for (const [old, oldState] of states) {
    if (states.size <= MAX_STATES) {
      break;
    }
    if (!kept(old, oldState)) {
      states.delete(old);
    }
  }
}

interface Run {
  child: ChildProcess;
  state: RunState;
  outputTimer: NodeJS.Timeout | null;
  stopTimers: NodeJS.Timeout[];
}

export class ProcessRunner extends EventEmitter<{ state: [key: string, state: RunState] }> {
  private readonly logger: Logger;
  // The last run of every key
  private readonly states = new Map<string, RunState>();
  private readonly runs = new Map<string, Run>();

  constructor(logger: Logger) {
    super();
    this.logger = logger;
  }

  running(key: string): boolean {
    return this.runs.has(key);
  }

  // Copies, of the keys that pass
  snapshot(filter: (key: string) => boolean = () => true): { key: string; state: RunState }[] {
    return [...this.states].filter(([key]) => filter(key)).map(([key, state]) => ({ key, state: { ...state } }));
  }

  // false if it runs already. env: added to the server's
  start(key: string, command: string, env: Record<string, string>, label: string): boolean {
    if (this.runs.has(key)) {
      return false;
    }
    const state: RunState = {
      running: true,
      startedAt: Date.now(),
      finishedAt: null,
      exitCode: null,
      signal: null,
      error: null,
      output: '',
    };
    // detached: a process group of its own, so that stopping it reaches
    // everything it started
    const child = spawn('/bin/bash', ['-c', command], {
      cwd: os.homedir(),
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUNBUFFERED: '1', RCUTILS_COLORIZED_OUTPUT: '0', ...env },
    });
    const run: Run = { child, state, outputTimer: null, stopTimers: [] };
    this.runs.set(key, run);
    this.logger.info(`${label}: running \`${command}\` (pid ${child.pid ?? '-'})`);

    const onOutput = (chunk: string) => {
      state.output = (state.output + stripAnsi(chunk)).slice(-OUTPUT_LIMIT);
      run.outputTimer ??= setTimeout(() => {
        run.outputTimer = null;
        this.publish(key, state);
      }, OUTPUT_PERIOD_MS);
    };
    child.stdout?.setEncoding('utf8').on('data', onOutput);
    child.stderr?.setEncoding('utf8').on('data', onOutput);
    // 'exit', not 'close': what the command left running in the background may
    // keep its output open long after it finished
    child.on('exit', (exitCode, signal) => this.finish(key, run, { exitCode, signal, error: null }));
    child.on('error', (e) => this.finish(key, run, { exitCode: null, signal: null, error: errorMessage(e) }));
    this.publish(key, state);
    return true;
  }

  stop(key: string): void {
    const run = this.runs.get(key);
    if (!run || run.stopTimers.length > 0) {
      return;
    }
    this.logger.info(`Stopping the command of ${key}`);
    const signal = (name: NodeJS.Signals) => this.signal(run, name);
    signal('SIGINT');
    run.stopTimers.push(
      setTimeout(() => signal('SIGTERM'), STOP_ESCALATION_MS),
      setTimeout(() => signal('SIGKILL'), 2 * STOP_ESCALATION_MS),
    );
  }

  // The server is shutting down
  stopAll(): void {
    for (const run of this.runs.values()) {
      this.signal(run, 'SIGTERM');
    }
  }

  private signal(run: Run, name: NodeJS.Signals): void {
    if (run.child.pid === undefined) {
      return;
    }
    try {
      // The whole process group
      process.kill(-run.child.pid, name);
    } catch {
      // Already gone
    }
  }

  private finish(key: string, run: Run, result: Pick<RunState, 'exitCode' | 'signal' | 'error'>): void {
    if (this.runs.get(key) !== run) {
      return;
    }
    this.runs.delete(key);
    run.stopTimers.forEach(clearTimeout);
    if (run.outputTimer) {
      clearTimeout(run.outputTimer);
    }
    Object.assign(run.state, result, { running: false, finishedAt: Date.now() });
    const { exitCode, signal, error } = run.state;
    this.logger.info(
      `Command of ${key} ${error ? `failed: ${error}` : signal ? `killed by ${signal}` : `exited with ${exitCode}`}`,
    );
    this.publish(key, run.state);
  }

  private publish(key: string, state: RunState): void {
    const copy = { ...state };
    setLatest(this.states, key, copy, (old) => this.runs.has(old));
    this.emit('state', key, copy);
  }
}
