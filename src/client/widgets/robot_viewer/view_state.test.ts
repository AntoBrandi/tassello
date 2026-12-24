import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { DisplayState, ViewerState } from './Viewer.ts';
import { frameOptions, viewerWords } from './view_state.ts';

const display = (name: string, level: DisplayState['level'], message = '', notes: DisplayState['notes'] = []): DisplayState => ({
  id: name,
  name,
  level,
  message,
  notes,
});
const state = (displays: DisplayState[], frameError: string | null = null): ViewerState => ({
  frames: ['base_link', 'odom'],
  fixedFrame: 'odom',
  autoFrame: 'base_link',
  frameError,
  displays,
});

test('the first display that waits hides the view, until one shows something', () => {
  assert.deepEqual(viewerWords(null, 'None'), { problem: null, info: [], notes: [] });
  assert.deepEqual(viewerWords(state([]), 'None').problem, { level: 'waiting', message: 'None' });
  const waits = display('Map', 'waiting', 'Waiting for /map');
  const failed = display('Scan', 'error', 'No topic');
  const hidden = viewerWords(state([waits, failed]), '');
  assert.deepEqual(hidden.problem, { level: 'waiting', message: 'Waiting for /map' });
  assert.deepEqual(hidden.notes, [{ text: 'Scan: No topic', tone: 'warn' }]);
  const shown = viewerWords(state([waits, display('TF', 'ok')]), '');
  assert.equal(shown.problem, null);
  assert.deepEqual(shown.notes, [{ text: 'Map: Waiting for /map', tone: 'warn' }]);
});

test('notes: what is highlighted first, what is loading apart', () => {
  const robot = display('Robot', 'ok', '', [
    { text: 'Meshes 3/9', tone: 'info' },
    { text: 'No mesh', tone: 'warn' },
    { text: 'arm_1: 12°/s', tone: 'accent' },
  ]);
  const { info, notes } = viewerWords(state([robot], 'No frame "odom"'), '');
  assert.deepEqual(info.map(({ text }) => text), ['Meshes 3/9']);
  assert.deepEqual(notes.map(({ text }) => text), ['arm_1: 12°/s', 'No frame "odom"', 'No mesh']);
});

test('the frame chosen is listed though it is not there', () => {
  assert.deepEqual(frameOptions(state([]), 'odom').map(({ label }) => label), ['Auto (base_link)', 'base_link', 'odom']);
  assert.deepEqual(frameOptions(null, 'map'), [
    { value: '', label: 'Auto' },
    { value: 'map', label: 'map' },
  ]);
});
