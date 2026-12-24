import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { MuxInput, MuxRelay, TwistMuxState } from '../../../shared/twist_mux.ts';
import { relayControls, stepKind, type MuxControls } from './controls.ts';
import { muxLayout } from './model.ts';
import { MuxFlow, muxScene } from './scene.ts';

const NONE = { passed: 0, outranked: 0, locked: 0, dropped: 0 };

const input = (name: string, priority: number, fields: Partial<MuxInput> = {}): MuxInput => ({
  name,
  topic: `/${name}`,
  timeout: 0.5,
  priority,
  publishers: [],
  lastAt: 1000,
  rate: 10,
  twist: null,
  expired: false,
  masked: false,
  selected: false,
  flow: NONE,
  error: '',
  ...fields,
});

const stateOf = (fields: Partial<TwistMuxState> = {}): TwistMuxState => ({
  node: '/twist_mux',
  self: '/tassello',
  found: true,
  inputType: null,
  outputType: null,
  configFrom: 'parameters',
  inputs: [input('nav', 10), input('joy', 100, { selected: true })],
  locks: [],
  output: { topic: '/cmd_vel', publishers: [], lastAt: null, rate: 0, twist: null, source: null, flow: { inputs: {}, other: 0 }, error: '' },
  lockPriority: 0,
  lockedBy: null,
  selected: 'joy',
  diagnostics: null,
  problems: [],
  relay: null,
  time: 1000,
  ...fields,
});

const sceneOf = (state: TwistMuxState, width = 380) =>
  muxScene(state, muxLayout(width, 500, state.inputs.length, state.locks.length), 1000);

test('the arm points at the input that has the priority, else is open', () => {
  const scene = sceneOf(stateOf());
  assert.deepEqual(scene.ordered.map(({ name }) => name), ['joy', 'nav']);
  assert.equal(scene.lane, 0);
  assert.equal(scene.passing, true);
  assert.deepEqual(scene.armEnd, scene.layout.inputWires[0][1]);

  const open = sceneOf(stateOf({ selected: null }));
  assert.equal(open.lane, -1);
  assert.equal(open.passing, false);
  assert.ok(open.armEnd.x > open.layout.mux.x0 && open.armEnd.x < open.layout.mux.x1);
});

test('the line under the inputs that the locks leave', () => {
  assert.equal(sceneOf(stateOf()).lineY, null);
  const { lineY, layout } = sceneOf(stateOf({ lockPriority: 50, lockedBy: 'pause' }));
  assert.ok(lineY !== null && lineY > layout.inputs[0].y + layout.inputs[0].h && lineY < layout.inputs[1].y);
  // None left: above them all
  const all = sceneOf(stateOf({ lockPriority: 255, lockedBy: 'stop' }));
  assert.ok(all.lineY !== null && all.lineY < all.layout.inputs[0].y);
});

test('a message that passes goes on to the output, one that does not stops at the mux', () => {
  for (const width of [380, 900]) {
    const inputs = [
      input('nav', 10, { flow: { ...NONE, outranked: 1 } }),
      input('joy', 100, { selected: true, flow: { ...NONE, passed: 1 } }),
    ];
    const scene = sceneOf(stateOf({ inputs }), width);
    const flow = new MuxFlow();
    flow.add(scene, 0);
    assert.equal(flow.step(scene, 0), true);
    assert.equal(flow.dots.length, 2);
    const [passed, stopped] = [flow.dots.find((d) => d.kind === 'passed')!, flow.dots.find((d) => d.kind === 'outranked')!];
    const seen = { passed: { x: 0, y: 0 }, burst: false };
    let t = 0;
    while (t < 10_000 && flow.step(scene, (t += 16))) {
      if (flow.dots.includes(passed)) {
        seen.passed = { x: passed.x, y: passed.y };
      }
      if (stopped.burst) {
        seen.burst = true;
        assert.equal(stopped.x, scene.layout.mux.x0);
      }
    }
    assert.ok(t < 10_000, 'it comes to rest');
    assert.equal(seen.burst, true);
    assert.deepEqual(seen.passed, scene.layout.outputPath.at(-1));
    assert.deepEqual(flow.arm, scene.armEnd);
  }
});

test('a fast topic is a steady stream, and what is late is not drawn', () => {
  const scene = sceneOf(stateOf({ inputs: [input('nav', 10, { flow: { ...NONE, dropped: 5 } })] }));
  const flow = new MuxFlow();
  // 50 Hz for 2 s, told ten times a second
  let drawn = 0;
  for (let t = 0; t < 2000; t += 100) {
    flow.add(scene, t);
    const before = new Set(flow.dots);
    flow.step(scene, t + 99);
    drawn += flow.dots.filter((dot) => !before.has(dot)).length;
  }
  assert.ok(drawn >= 15 && drawn <= 22, `${drawn} drawn`);

  const late = new MuxFlow();
  late.add(scene, 0);
  assert.equal(late.step(scene, 5000), false);
  assert.equal(late.dots.length, 0);
});

test('other publishers’ messages reach the output from beside the mux', () => {
  const { output } = stateOf();
  const state = stateOf({ output: { ...output, publishers: ['/other'], flow: { inputs: {}, other: 1 } } });
  assert.equal(sceneOf(stateOf()).bypass, null);
  for (const width of [380, 900]) {
    const scene = sceneOf(state, width);
    const flow = new MuxFlow();
    flow.add(scene, 0);
    flow.step(scene, 0);
    assert.deepEqual(flow.dots.map(({ kind }) => kind), ['other']);
    assert.deepEqual({ x: flow.dots[0].x, y: flow.dots[0].y }, scene.bypass![0]);
  }
});

test('the relay’s buttons', () => {
  const axis = { min: 0.2, max: 1 };
  const relay: MuxRelay = {
    node: '/joystick_relay',
    actions: ['priority', 'turbo-increase', 'turbo-decrease', 'turbo-reset'],
    priorityTopic: '/joy_priority',
    manual: false,
    lock: 'joystick',
    input: 'joy',
    inputTopic: null,
    outputTopic: null,
    turbo: { steps: 4, initStep: 1, forward: axis, backward: axis, lateral: axis, angular: axis },
    linearStep: { low: 1, high: 1 },
    angularStep: null,
    error: '',
  };
  const sent: string[] = [];
  const controls: MuxControls = { allowed: true, pending: null, send: (key) => sent.push(key) };
  const { modes, steppers, reset } = relayControls(relay, controls);
  assert.deepEqual(modes.map(({ label, active, disabled }) => [label, active, disabled]), [
    ['Autonomous', true, false],
    ['Manual', false, false],
  ]);
  // It is so already: nothing to ask
  modes[0].press();
  modes[1].press();
  assert.deepEqual(sent, ['priority']);
  // No action for turning alone
  assert.deepEqual(steppers.map(({ label }) => label), ['Speed']);
  assert.deepEqual([steppers[0].down.disabled, steppers[0].down.title], [true, 'Already at step 1']);
  assert.equal(steppers[0].up.disabled, false);
  assert.equal(reset?.disabled, false);

  const viewer = relayControls(relay, { ...controls, allowed: false });
  assert.deepEqual(viewer.modes.map(({ disabled }) => disabled), [false, true]);
  assert.equal(viewer.steppers[0].up.title, 'Takes an operator');
  const busy = relayControls(relay, { ...controls, pending: 'turbo-reset' });
  assert.ok(busy.modes.every(({ disabled }) => disabled) && busy.reset?.pending);
  assert.deepEqual(relayControls({ ...relay, turbo: null }, controls).steppers, []);
  assert.deepEqual([1, 2, 3, 4].map((step) => stepKind({ low: 2, high: 3 }, step)), ['on', 'on', 'maybe', 'off']);
});
