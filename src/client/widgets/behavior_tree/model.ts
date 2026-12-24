// What the behavior tree inspector knows of the tree: its nodes, as the
// server sends them (src/server/behavior_trees.ts), and their states.

import type {
  BehaviorTreeInfo,
  BehaviorTreeUpdate,
  BtNode,
  BtNodeState,
  BtTransition,
  StreamStatus,
} from '../../../shared/protocol.ts';

// Transitions kept, for the log
const TRANSITIONS = 500;

// Numbered as they come: what the log's rows are known by
export interface LoggedTransition extends BtTransition {
  id: number;
}

export interface Model {
  // The tree's file was read, or failed to be: the server answered
  received: boolean;
  // Of the tree: another for every tree received
  version: number;
  treeId: string;
  // The tree's, then the log's that are not in it
  nodes: BtNode[];
  treeSize: number;
  children: number[][];
  depths: number[];
  // By node; undefined: no state known
  states: (BtNodeState | undefined)[];
  // The latest, oldest first
  transitions: LoggedTransition[];
  nextId: number;
  error: string | null;
  warnings: string[];
  mismatch: string | null;
}

export const EMPTY: Model = {
  received: false,
  version: 0,
  treeId: '',
  nodes: [],
  treeSize: 0,
  children: [],
  depths: [],
  states: [],
  transitions: [],
  nextId: 0,
  error: null,
  warnings: [],
  mismatch: null,
};

export type Action =
  | { type: 'reset' }
  | { type: 'tree'; tree: BehaviorTreeInfo }
  | { type: 'update'; update: BehaviorTreeUpdate };

function sameTree(model: Model, tree: BehaviorTreeInfo): boolean {
  return (
    model.received &&
    model.treeId === tree.treeId &&
    model.treeSize === tree.nodes.length &&
    tree.nodes.every((node, i) => {
      const known = model.nodes[i];
      return (
        known.name === node.name &&
        known.type === node.type &&
        known.parent === node.parent &&
        JSON.stringify(known.ports) === JSON.stringify(node.ports)
      );
    })
  );
}

function withNodes(model: Model, nodes: BtNode[]): Model {
  const children: number[][] = nodes.map(() => []);
  const depths: number[] = [];
  nodes.forEach((node, index) => {
    depths.push(node.parent < 0 ? 0 : depths[node.parent] + 1);
    if (node.parent >= 0) {
      children[node.parent].push(index);
    }
  });
  return { ...model, nodes, children, depths };
}

export function reduce(model: Model, action: Action): Model {
  switch (action.type) {
    case 'reset':
      return { ...EMPTY, version: model.version + 1 };
    case 'tree': {
      const { treeId, nodes, error, warnings } = action.tree;
      if (sameTree(model, action.tree)) {
        // Again, as the connection came back: the reset that follows will do
        return { ...model, error, warnings };
      }
      const tree = { ...EMPTY, received: true, version: model.version + 1, treeId, treeSize: nodes.length, error, warnings };
      return withNodes(tree, nodes);
    }
    case 'update': {
      const { reset, added, states, transitions, mismatch } = action.update;
      let next = model;
      if (reset || added.length > 0) {
        next = withNodes(model, [...model.nodes.slice(0, reset ? model.treeSize : undefined), ...added]);
      }
      const known = reset ? [] : [...model.states];
      for (const state of states) {
        known[state.node] = state;
      }
      const numbered = transitions.map((transition, i) => ({ ...transition, id: model.nextId + i }));
      return {
        ...next,
        states: known,
        transitions: (reset ? numbered : [...model.transitions, ...numbered]).slice(-TRANSITIONS),
        nextId: model.nextId + transitions.length,
        mismatch,
      };
    }
  }
}

export type Tone = 'running' | 'success' | 'failure' | 'skipped' | 'idle';

export function toneOf(status: string | null | undefined): Tone {
  switch (status) {
    case 'RUNNING':
      return 'running';
    case 'SUCCESS':
      return 'success';
    case 'FAILURE':
      return 'failure';
    case 'SKIPPED':
      return 'skipped';
    default:
      return 'idle';
  }
}

// IDLE -> Idle
export function statusLabel(status: string): string {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

// The running nodes none of whose children runs: what the tree is doing.
// visible: the node shown for each, when some are folded away
export function activeNodes(model: Model, visible: (node: number) => number = (node) => node): number[] {
  const active = new Set<number>();
  model.states.forEach((state, node) => {
    if (state?.status === 'RUNNING' && !model.children[node].some((child) => model.states[child]?.status === 'RUNNING')) {
      active.add(visible(node));
    }
  });
  return [...active];
}

// "Type" or "Type · name"
export function nodeLabel(node: BtNode): string {
  return node.name === node.type ? node.type : `${node.type} · ${node.name}`;
}

// The node shown for each: itself, or the outermost folded one above it
export function shownAs({ nodes }: Pick<Model, 'nodes'>, folded: ReadonlySet<number>, node: number): number {
  let shown = node;
  for (let parent = nodes[node].parent; parent >= 0; parent = nodes[parent].parent) {
    if (folded.has(parent)) {
      shown = parent;
    }
  }
  return shown;
}

// Of the tree's nodes: how many there are below each, itself included
export function subtreeSizes({ nodes, treeSize }: Pick<Model, 'nodes' | 'treeSize'>): number[] {
  const sizes = new Array<number>(nodes.length).fill(1);
  // Parents come before their children
  for (let index = treeSize - 1; index > 0; index--) {
    const { parent } = nodes[index];
    if (parent >= 0) {
      sizes[parent] += sizes[index];
    }
  }
  return sizes;
}

export interface ListRow {
  index: number;
  // Its children: -1 none, 0 shown, else folded away, how many nodes they are
  folded: number;
}

// The nodes in order, those under a folded one left out
export function listRows(model: Pick<Model, 'nodes' | 'treeSize' | 'children'>, folded: ReadonlySet<number>): ListRow[] {
  const sizes = subtreeSizes(model);
  const rows: ListRow[] = [];
  for (let index = 0; index < model.nodes.length; ) {
    const hidden = folded.has(index) ? sizes[index] - 1 : 0;
    rows.push({ index, folded: model.children[index].length === 0 ? -1 : hidden });
    index += hidden + 1;
  }
  return rows;
}

// A blackboard entry, of a port's value: {goal}
export function isEntry(value: string): boolean {
  return /^\{.*\}$/.test(value);
}

// What it does now; idle again, how it last ended
export function tonesOf(state: BtNodeState | undefined): { tone: Tone; result: Tone | null } {
  const tone = toneOf(state?.status);
  return { tone, result: tone === 'idle' && state?.result ? toneOf(state.result) : null };
}

// Of a row of the list
export function rowStatus(state: BtNodeState | undefined, now: number): string {
  if (!state?.status) {
    return '';
  }
  const { tone, result } = tonesOf(state);
  const text = statusLabel(state.status);
  if (tone === 'running' && state.since && now) {
    return `${text} · ${duration(now - state.since)}`;
  }
  return result ? `${text} · was ${state.result!.toLowerCase()}` : text;
}

// Shown in the details, of the node's
const NODE_TRANSITIONS = 8;

export interface NodeDetails {
  node: BtNode;
  state: BtNodeState | undefined;
  // From the root down
  ancestors: number[];
  since: string;
  ports: [string, string][];
  // The latest first
  recent: LoggedTransition[];
}

export function nodeDetails(model: Model, index: number, now: number): NodeDetails {
  const node = model.nodes[index];
  const state = model.states[index];
  const ancestors: number[] = [];
  for (let { parent } = node; parent >= 0; parent = model.nodes[parent].parent) {
    ancestors.unshift(parent);
  }
  return {
    node,
    state,
    ancestors,
    since: state?.since ? `for ${duration(now - state.since)}` : state?.status ? 'since before this page' : 'not seen changing',
    ports: Object.entries(node.ports),
    recent: model.transitions.filter((t) => t.node === index).slice(-NODE_TRANSITIONS).reverse(),
  };
}

export interface TreeLine {
  text: string;
  tone: 'error' | Tone;
}

// What the tree is doing, in a line
export function treeSummary(model: Model, status: { state: StreamStatus['state']; message: string }, now: number): TreeLine {
  if (status.state === 'error') {
    return { text: status.message, tone: 'error' };
  }
  // What it does first, actions and conditions, then what waits for them
  const rank = (node: number) => (['action', 'condition'].includes(model.nodes[node].kind ?? '') ? 0 : 1);
  const active = activeNodes(model).sort((a, b) => rank(a) - rank(b));
  if (active.length > 0) {
    const names = active.slice(0, 2).map((node) => model.nodes[node].name);
    const since = model.states[active[0]]?.since;
    return {
      text: `Running ${names.join(', ')}${active.length > 2 ? ` and ${active.length - 2} more` : ''}${
        since ? ` · ${duration(now - since)}` : ''
      }`,
      tone: 'running',
    };
  }
  const root = model.treeSize > 0 ? model.states[0] : undefined;
  if (root?.status === 'SUCCESS' || root?.status === 'FAILURE') {
    return { text: root.status === 'SUCCESS' ? 'Succeeded' : 'Failed', tone: toneOf(root.status) };
  }
  if (root?.result) {
    return {
      text: `Idle · its last run ${root.result === 'SUCCESS' ? 'succeeded' : 'failed'}${root.since ? `, ${duration(now - root.since)} ago` : ''}`,
      tone: 'idle',
    };
  }
  return { text: status.state === 'waiting' ? status.message : 'Idle', tone: 'idle' };
}

export interface TreeBanner {
  text: string;
  // All of it, if there is more
  title?: string;
  tone: 'error' | 'warning';
}

// What is wrong with the tree's file, or between it and the log
export function treeBanners({ error, mismatch, warnings }: Pick<Model, 'error' | 'mismatch' | 'warnings'>): TreeBanner[] {
  const banners: TreeBanner[] = [];
  if (error) {
    banners.push({ text: `${error}. The nodes are the log’s`, tone: 'error' });
  }
  if (mismatch) {
    banners.push({ text: mismatch, tone: 'warning' });
  }
  if (warnings.length > 0) {
    banners.push({
      text: warnings[0] + (warnings.length > 1 ? ` (and ${warnings.length - 1} more)` : ''),
      title: warnings.join('\n'),
      tone: 'warning',
    });
  }
  return banners;
}

export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) {
    return `${s} s`;
  }
  if (s < 3600) {
    return `${Math.floor(s / 60)} min ${s % 60} s`;
  }
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

// 14:03:27.512, in the page's time zone
export function clockTime(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number, length = 2) => String(value).padStart(length, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}
