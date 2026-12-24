import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { BehaviorTreeInfo, BehaviorTreeUpdate, BtNode } from '../../../shared/protocol.ts';
import {
  activeNodes,
  EMPTY,
  listRows,
  nodeDetails,
  reduce,
  rowStatus,
  shownAs,
  tonesOf,
  treeBanners,
  treeSummary,
  type Model,
} from './model.ts';
import { nodeSizes } from './tree_graph.ts';

const node = (name: string, parent: number): BtNode => ({ name, type: name, kind: 'action', parent, ports: {} });
const info: BehaviorTreeInfo = {
  type: 'bt.tree',
  id: 1,
  treeId: 'Main',
  nodes: [node('Root', -1), node('A', 0), node('B', 0), node('B1', 2)],
  error: null,
  warnings: [],
};

function update(fields: Partial<BehaviorTreeUpdate>): BehaviorTreeUpdate {
  return { type: 'bt', id: 1, reset: false, added: [], states: [], transitions: [], mismatch: null, ...fields };
}

const state = (index: number, status: string) => ({
  node: index,
  status,
  result: null,
  since: 1,
  changes: 1,
  successes: 0,
  failures: 0,
});

test('the tree, then its states and transitions', () => {
  let model = reduce(EMPTY, { type: 'tree', tree: info });
  assert.deepEqual(model.children, [[1, 2], [], [3], []]);
  assert.deepEqual(model.depths, [0, 1, 1, 2]);
  model = reduce(model, {
    type: 'update',
    update: update({
      reset: true,
      states: [state(0, 'RUNNING'), state(2, 'RUNNING'), state(3, 'RUNNING')],
      transitions: [{ time: 5, node: 3, from: 'IDLE', to: 'RUNNING' }],
    }),
  });
  assert.deepEqual(activeNodes(model), [3]);
  // Folded away, B1 shows as B
  assert.deepEqual(activeNodes(model, (n) => (n === 3 ? 2 : n)), [2]);
  model = reduce(model, {
    type: 'update',
    update: update({
      added: [node('Docking', -1)],
      states: [state(3, 'SUCCESS')],
      transitions: [{ time: 6, node: 3, from: 'RUNNING', to: 'SUCCESS' }],
      mismatch: 'A node of the log not in the tree file',
    }),
  });
  assert.equal(model.nodes.length, 5);
  assert.equal(model.treeSize, 4);
  assert.equal(model.states[0]?.status, 'RUNNING');
  assert.equal(model.states[3]?.status, 'SUCCESS');
  assert.deepEqual(model.transitions.map((t) => t.id), [0, 1]);
  assert.deepEqual(activeNodes(model), [2]);
});

test('a reset replaces the states and the nodes added', () => {
  let model = reduce(EMPTY, { type: 'tree', tree: info });
  model = reduce(model, { type: 'update', update: update({ added: [node('X', -1)], states: [state(1, 'FAILURE')] }) });
  model = reduce(model, { type: 'update', update: update({ reset: true, added: [node('Y', -1)], states: [state(2, 'IDLE')] }) });
  assert.deepEqual(model.nodes.map((n) => n.name), ['Root', 'A', 'B', 'B1', 'Y']);
  assert.equal(model.states[1], undefined);
  assert.equal(model.states[2]?.status, 'IDLE');
});

test('the same tree again (the connection came back) keeps what is shown until the reset', () => {
  let model = reduce(EMPTY, { type: 'tree', tree: info });
  model = reduce(model, { type: 'update', update: update({ reset: true, states: [state(1, 'RUNNING')] }) });
  const again = reduce(model, { type: 'tree', tree: { ...info } });
  assert.equal(again.version, model.version);
  assert.equal(again.states[1]?.status, 'RUNNING');
  const other = reduce(model, { type: 'tree', tree: { ...info, nodes: info.nodes.slice(0, 2) } });
  assert.equal(other.version, model.version + 1);
  assert.equal(other.states.length, 0);
});

const of = (...states: ReturnType<typeof state>[]): Model =>
  reduce(reduce(EMPTY, { type: 'tree', tree: info }), { type: 'update', update: update({ reset: true, states }) });
const LIVE = { state: 'streaming' as const, message: '' };

test('folded away, a node stands for those under it', () => {
  const model = of();
  assert.deepEqual(listRows(model, new Set()), [
    { index: 0, folded: 0 },
    { index: 1, folded: -1 },
    { index: 2, folded: 0 },
    { index: 3, folded: -1 },
  ]);
  assert.deepEqual(listRows(model, new Set([2])).at(-1), { index: 2, folded: 1 });
  assert.deepEqual(listRows(model, new Set([0, 2])), [{ index: 0, folded: 3 }]);
  assert.equal(shownAs(model, new Set(), 3), 3);
  assert.equal(shownAs(model, new Set([2]), 3), 2);
  assert.equal(shownAs(model, new Set([0, 2]), 3), 0, 'the outermost');
});

test('what the tree is doing, in a line', () => {
  const run = of(state(0, 'RUNNING'), state(1, 'RUNNING'), state(2, 'RUNNING'), state(3, 'RUNNING'));
  assert.deepEqual(treeSummary(run, LIVE, 5001), { text: 'Running A, B1 · 5 s', tone: 'running' });
  assert.deepEqual(treeSummary(of(state(0, 'SUCCESS')), LIVE, 0), { text: 'Succeeded', tone: 'success' });
  const ended = of({ ...state(0, 'IDLE'), result: 'FAILURE' } as unknown as ReturnType<typeof state>);
  assert.deepEqual(treeSummary(ended, LIVE, 3001), { text: 'Idle · its last run failed, 3 s ago', tone: 'idle' });
  assert.equal(treeSummary(of(), { state: 'waiting', message: 'No log yet' }, 0).text, 'No log yet');
  assert.equal(treeSummary(run, { state: 'error', message: 'Not the log' }, 0).tone, 'error');
});

test('a node’s status in words, and its details', () => {
  assert.equal(rowStatus(undefined, 0), '');
  assert.equal(rowStatus(state(1, 'RUNNING'), 2001), 'Running · 2 s');
  const idle = { ...state(1, 'IDLE'), result: 'SUCCESS' } as unknown as ReturnType<typeof state>;
  assert.equal(rowStatus(idle, 0), 'Idle · was success');
  assert.deepEqual(tonesOf(idle), { tone: 'idle', result: 'success' });

  const model = reduce(of(state(3, 'RUNNING')), {
    type: 'update',
    update: update({ transitions: Array.from({ length: 10 }, (_, i) => ({ time: i, node: i % 5 === 0 ? 1 : 3, from: 'IDLE', to: 'RUNNING' })) }),
  });
  const { ancestors, since, recent } = nodeDetails(model, 3, 60_001);
  assert.deepEqual(ancestors, [0, 2]);
  assert.equal(since, 'for 1 min 0 s');
  assert.deepEqual(recent.map(({ time }) => time), [9, 8, 7, 6, 4, 3, 2, 1]);
  assert.equal(nodeDetails(model, 1, 0).since, 'not seen changing');
});

test('what is wrong with the tree’s file', () => {
  assert.deepEqual(treeBanners({ error: null, mismatch: null, warnings: [] }), []);
  const [error, warning] = treeBanners({ error: 'No such file', mismatch: null, warnings: ['One', 'Two', 'Three'] });
  assert.deepEqual(error, { text: 'No such file. The nodes are the log’s', tone: 'error' });
  assert.deepEqual(warning, { text: 'One (and 2 more)', title: 'One\nTwo\nThree', tone: 'warning' });
});

test('a node is as wide as its labels, within limits, and taller with its ports', () => {
  const size = (fields: Partial<BtNode>, ports = false) => nodeSizes([{ ...node('Wait', -1), ...fields }], ports, (text) => text.length * 7)[0];
  assert.deepEqual(size({}), { width: 88, height: 40 });
  assert.deepEqual(size({ name: 'Wait for the door' }), { width: 17 * 7 + 45, height: 40 });
  assert.equal(size({ name: 'x'.repeat(100) }).width, 240);
  assert.deepEqual(size({ ports: { goal: '{goal}' } }), { width: 88, height: 40 });
  assert.deepEqual(size({ ports: { goal: '{goal}', server_timeout: '1000' } }, true), { width: 20 * 7 + 24, height: 40 + 2 * 15 + 11 });
});
