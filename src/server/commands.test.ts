import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { RunState } from '../shared/protocol.ts';
import { CommandRunner, commandKey } from './commands.ts';
import type { PanelStore } from './panels.ts';
import { ProcessRunner } from './processes.ts';

const silent = { debug() {}, info() {}, warn() {}, error() {} };

function run(running: boolean): RunState {
  return { running, startedAt: 1, finishedAt: running ? null : 2, exitCode: running ? null : 0, signal: null, error: null, output: '' };
}

function remoteKeys(commands: CommandRunner): string[] {
  return commands
    .snapshot()
    .filter((state) => state.robot !== undefined)
    .map((state) => commandKey(state.panelId, state.widgetId, state.robot!));
}

test('the runs on robots kept are the latest, those running, and those of the robots the hub has', () => {
  const commands = new CommandRunner({} as PanelStore, silent, new ProcessRunner(silent));
  const running = commandKey('p', 'long', 'tb1');
  commands.remoteState(running, run(true));
  for (let n = 0; n < 2100; n++) {
    commands.remoteState(commandKey('p', `w${n}`, n % 2 ? 'tb1' : 'tb2'), run(false));
  }
  const kept = remoteKeys(commands);
  assert.equal(kept.length, 2000);
  assert.ok(kept.includes(running));
  assert.ok(kept.includes(commandKey('p', 'w2099', 'tb1')));
  assert.ok(!kept.includes(commandKey('p', 'w0', 'tb2')));
  commands.forgetRobot('tb1');
  assert.ok(remoteKeys(commands).every((key) => key.endsWith('@tb2')));
});
