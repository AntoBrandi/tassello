import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { GraphView, type GraphViewOptions, type View } from './graph_view.ts';
import type { Box } from './layout.ts';

// Frames, by hand
let frames: (() => void)[] = [];
let clock = 0;
const run = (ms: number) => {
  for (const until = clock + ms; clock < until; ) {
    clock += 16;
    const due = frames;
    frames = [];
    due.forEach((frame) => frame());
  }
};
beforeEach((t) => {
  frames = [];
  clock = 0;
  const context = t as unknown as { mock: { method: (object: object, name: string, fake: () => number) => void } };
  context.mock.method(performance, 'now', () => clock);
  Object.assign(globalThis, {
    requestAnimationFrame: (frame: () => void) => frames.push(frame),
    cancelAnimationFrame: (id: number) => id > 0 && frames.splice(id - 1, 1, () => {}),
  });
});

const box = (x: number, y: number): Box => ({ x, y, width: 100, height: 40 });

function graphOf(options: Partial<GraphViewOptions<string>> = {}, size: [number, number] = [400, 300]) {
  const told: string[] = [];
  const views: View[] = [];
  const graph = new GraphView<string>((view) => views.push(view));
  graph.options = {
    layout: { boxes: new Map([[0, box(100, 0)], [1, box(0, 80)], [2, box(200, 80)]]), width: 300, height: 120 },
    root: 0,
    vertical: true,
    version: 1,
    covered: 0,
    top: 50,
    minFirstZoom: 0.5,
    reducedMotion: () => true,
    onTap: (target) => told.push(`tap ${target}`),
    onPan: () => told.push('pan'),
    ...options,
  };
  graph.resize(...size);
  return { graph, told, views };
}

test('the first view fits the tree under what is kept clear, no larger than it is', () => {
  const { graph } = graphOf();
  assert.deepEqual(graph.view, { k: 1, x: 50, y: 107 });
});

test('a tree too large to be read whole starts from its root; fit shows it all', () => {
  const large = { boxes: new Map([[0, box(1950, 0)]]), width: 4000, height: 1000 };
  const { graph } = graphOf({ layout: large });
  assert.deepEqual(graph.view, { k: 0.5, x: 200 - 2000 * 0.5, y: 50 });
  graph.fit(true);
  assert.equal(graph.view!.k, 0.1);
  const { graph: sideways } = graphOf({ layout: large, vertical: false });
  assert.deepEqual(sideways.view, { k: 0.5, x: 16, y: 175 - 20 * 0.5 });
});

test('a press is a tap, unless it moves: then it pans', () => {
  const { graph, told } = graphOf();
  graph.press(1, { x: 10, y: 10 }, 'node');
  graph.move(1, { x: 13, y: 12 });
  graph.lift(1, false);
  assert.deepEqual(told, ['tap node']);
  const { x, y } = graph.view!;
  graph.press(1, { x: 10, y: 10 }, 'node');
  graph.move(1, { x: 40, y: 10 });
  graph.move(1, { x: 50, y: 30 });
  graph.lift(1, false);
  assert.deepEqual(told, ['tap node', 'pan']);
  assert.deepEqual(graph.view, { k: 1, x: x + 40, y: y + 20 });
  // One the system takes is not a tap
  graph.press(1, { x: 10, y: 10 }, 'node');
  graph.lift(1, true);
  assert.equal(told.length, 2);
});

test('a pinch keeps what is between the fingers there, and a finger left pans on', () => {
  const { graph, told } = graphOf();
  const at = { x: 150, y: 150 };
  const before = graph.toLayout(at)!;
  graph.press(1, { x: 100, y: 150 }, 'a');
  graph.press(2, { x: 200, y: 150 }, 'b');
  graph.move(1, { x: 50, y: 150 });
  graph.move(2, { x: 250, y: 150 });
  assert.equal(graph.view!.k, 2);
  const after = graph.toLayout(at)!;
  assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 1e-6);
  graph.lift(2, false);
  const { x } = graph.view!;
  graph.move(1, { x: 60, y: 150 });
  assert.equal(graph.view!.x, x + 10);
  graph.lift(1, false);
  assert.ok(!told.some((each) => each.startsWith('tap')));
});

test('the zoom has its limits', () => {
  const { graph } = graphOf();
  graph.zoomAt({ x: 0, y: 0 }, 100);
  assert.equal(graph.view!.k, 2.5);
  graph.zoomAt({ x: 0, y: 0 }, 1e-4);
  assert.equal(graph.view!.k, 0.1);
});

test('nodes out of view are brought in, beside what covers it', () => {
  const { graph } = graphOf({ covered: 200 });
  graph.reveal([2], false);
  assert.deepEqual(graph.view, { k: 1, x: 100 - 250, y: (50 + 300 - 16) / 2 - 100 }, 'centred');
  // In view already: only if always
  const { graph: still } = graphOf();
  const first = still.view;
  still.reveal([2], false);
  assert.deepEqual(still.view, first);
  still.reveal([2], true);
  assert.notDeepEqual(still.view, first);
});

test('brought in smoothly, unless motion is reduced', () => {
  const { graph, views } = graphOf({ reducedMotion: () => false });
  views.length = 0;
  graph.reveal([2], true);
  run(320);
  assert.ok(views.length > 10);
  assert.ok(Math.abs(graph.view!.x - (200 - 250)) < 1e-6);
});

test('a node folded stays where it was; else a new layout fits, unless the view was moved', () => {
  const { graph } = graphOf();
  graph.keepInPlace(0);
  const place = graph.view!.x + 100;
  graph.options = { ...graph.options, layout: { boxes: new Map([[0, box(0, 0)]]), width: 100, height: 40 } };
  graph.newLayout();
  assert.equal(graph.view!.x, place);
  graph.newLayout();
  assert.equal(graph.view!.x, 150, 'fits');
  graph.zoomAt({ x: 0, y: 0 }, 1.5);
  const { view } = graph;
  graph.newLayout();
  graph.resize(500, 500);
  assert.deepEqual(graph.view, view);
  graph.newTree();
  graph.newLayout();
  assert.equal(graph.view!.k, 1);
});

test('a drag is followed in the layout’s points, and dropped, or cancelled', () => {
  const drags: string[] = [];
  const said = (name: string) => (point: { x: number; y: number } | null) => drags.push(`${name} ${point ? `${point.x},${point.y}` : '-'}`);
  const { graph, told } = graphOf({ onDragStart: (target) => target === 'node', onDragMove: said('at'), onDragEnd: said('drop') });
  const { x, y } = graph.view!;
  graph.press(1, { x: 100, y: 100 }, 'node');
  graph.move(1, { x: 150, y: 150 });
  graph.lift(1, false);
  assert.deepEqual(drags, [`at ${150 - x},${150 - y}`, `drop ${150 - x},${150 - y}`]);
  // By the system, a second finger, or on request
  for (const cancel of [() => graph.lift(1, true), () => graph.press(2, { x: 0, y: 0 }, ''), () => graph.cancelDrag()]) {
    drags.length = 0;
    graph.press(1, { x: 100, y: 100 }, 'node');
    graph.move(1, { x: 150, y: 150 });
    cancel();
    graph.lift(1, false);
    graph.lift(2, false);
    assert.deepEqual(drags.slice(1), ['drop -']);
  }
  assert.deepEqual(told, []);
  // Elsewhere, it pans
  graph.press(1, { x: 100, y: 100 }, 'none');
  graph.move(1, { x: 150, y: 150 });
  assert.deepEqual(told, ['pan']);
});

test('dragged by an edge, the view follows', () => {
  const { graph } = graphOf({ onDragStart: () => true });
  const { x, y } = graph.view!;
  graph.press(1, { x: 200, y: 150 }, 'node');
  graph.move(1, { x: 399, y: 150 });
  run(160);
  assert.ok(graph.view!.x < x - 100, 'to the right of it');
  assert.equal(graph.view!.y, y);
  graph.lift(1, false);
  const stopped = graph.view!.x;
  run(160);
  assert.equal(graph.view!.x, stopped);
});

test('held to drag: a press moved at once pans, one held drags from there', () => {
  const dragged: string[] = [];
  const { graph, told } = graphOf({
    holdToDrag: true,
    onDragStart: (target) => (dragged.push(`start ${target}`), target !== 'root'),
    onDragMove: ({ x, y }) => dragged.push(`${Math.round(x)},${Math.round(y)}`),
    onDragEnd: (point) => dragged.push(point ? 'dropped' : 'cancelled'),
  });
  const at = { x: 150, y: 150 };
  graph.press(1, at, 'node');
  graph.move(1, { x: 190, y: 150 });
  // Too late: it pans
  graph.hold();
  graph.lift(1, false);
  assert.deepEqual([told, dragged], [['pan'], []]);

  const { x, y } = graph.toLayout(at)!;
  graph.press(1, at, 'node');
  graph.hold();
  graph.move(1, { x: 170, y: 160 });
  graph.lift(1, false);
  assert.deepEqual(dragged, ['start node', `${x},${y}`, `${x + 20},${y + 10}`, 'dropped']);
  assert.deepEqual(told, ['pan']);

  // One that does not move is still tapped, or pans
  graph.press(1, at, 'root');
  graph.hold();
  graph.lift(1, false);
  assert.deepEqual(told, ['pan', 'tap root']);
});
