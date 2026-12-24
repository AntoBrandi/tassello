// The behavior tree editor's graph, but for its drawing: where its nodes go,
// what is folded away, and where a node dragged would go, for the page
// (EditorGraph.tsx) and phones (mobile/src/widgets/behavior_tree)

import { useEffect, useMemo, useRef, useState } from 'react';

import type { Point } from '../affine.ts';
import { dropTarget, newNodeTarget, type DropTarget, type EditorGraph } from './editor_model.ts';
import type { GraphView } from './graph_view.ts';
import { layoutTree, type Box, type Direction, type TreeLayout } from './layout.ts';
import { GAPS, nodeSizes, type TextWidth } from './tree_graph.ts';

// The empty tree's slot, where its first node goes
const SLOT = -1;
const SLOT_SIZE = { width: 150, height: 40 };
const DOUBLE_TAP_MS = 400;
const DOUBLE_TAP_PX = 8;
// The problems' mark, and its gap (.bte-problem)
const PROBLEM_PX = 22;

export interface EditorGraphProps {
  graph: EditorGraph;
  // Of the tree shown: another, a first view again
  version: unknown;
  direction: Direction;
  showPorts: boolean;
  // By key
  folded: ReadonlySet<number>;
  selected: number | null;
  // Brings the node of the key into view, whenever seq changes
  focus: { key: number; seq: number } | null;
  // Fits the whole tree, whenever it changes
  fitRequest: number;
  // Of the right side, what the properties cover
  covered: number;
  onSelect: (key: number | null) => void;
  // Double clicked
  onOpen: (key: number) => void;
  onFold: (key: number) => void;
  onMove: (key: number, target: DropTarget) => void;
}

// What is dragged: a node moved, or a new one (node: null)
interface Drag {
  node: number | null;
  // Where it would go
  target: DropTarget | null;
  // Where it is
  at: Point | null;
}

export interface EditorCard {
  index: number;
  box: Box;
  selected: boolean;
  // Its children: -1 none, 0 shown, else folded away, how many nodes they are
  folded: number;
  // The node dragged would go into it
  dropInto: boolean;
  dragged: boolean;
}

export interface EditorGraphView {
  layout: TreeLayout;
  cards: EditorCard[];
  links: TreeLayout['links'];
  // Of an empty tree, where its first node goes
  slot: Box | null;
  dropIntoSlot: boolean;
  // Beside a node, where the one dragged would go
  bar: Box | null;
  // The node dragged, by index, where it is
  ghost: { index: number; box: Box; goes: boolean } | null;
  // The node shown for each: itself, or the outermost folded one above it
  shownAs: (node: number) => number;
  dragging: boolean;
  // A node touched, or its fold's mark; null: neither
  tap: (view: { keepInPlace(node: number): void }, touched: { node: number; fold: boolean } | null, at: Point) => void;
  // Touched again, on what came over it: a double click all the same
  tapAgain: () => void;
  // false: it is not dragged
  startDrag: (node: number | null) => boolean;
  dragTo: (point: Point) => void;
  // null: cancelled
  drop: (point: Point | null) => void;
  // A new node's, at the point (null: no longer)
  dragNew: (point: Point | null, over: boolean) => DropTarget | null;
}

export function useEditorGraph(
  { graph, direction, showPorts, folded, selected, onSelect, onOpen, onFold, onMove }: EditorGraphProps,
  textWidth: TextWidth,
): EditorGraphView {
  const vertical = direction === 'vertical';
  const { nodes, children } = graph;
  const empty = children[0].length === 0;
  // Room for the problems' mark
  const sizes = useMemo(
    () =>
      nodeSizes(nodes, showPorts, textWidth).map((size, index) =>
        nodes[index].problems.length > 0 ? { ...size, width: size.width + PROBLEM_PX } : size,
      ),
    [nodes, showPorts, textWidth],
  );
  const layout = useMemo(
    () =>
      layoutTree(
        [0],
        (node) => (node === 0 && empty ? [SLOT] : node >= 0 && folded.has(nodes[node].key) ? [] : (children[node] ?? [])),
        (node) => (node === SLOT ? SLOT_SIZE : sizes[node]),
        direction,
        GAPS,
      ),
    [nodes, children, empty, folded, sizes, direction],
  );
  // The nodes' boxes, without the slot
  const boxes = useMemo(() => new Map([...layout.boxes].filter(([node]) => node !== SLOT)), [layout]);
  const links = useMemo(() => layout.links.filter((link) => link.child !== SLOT), [layout]);
  const counts = useMemo(() => {
    const sums = new Array<number>(nodes.length).fill(1);
    for (let index = nodes.length - 1; index > 0; index--) {
      sums[nodes[index].parent] += sums[index];
    }
    return sums;
  }, [nodes]);

  const [drag, setDrag] = useState<Drag | null>(null);
  const lastTap = useRef<{ node: number; time: number; at: Point } | null>(null);
  const slot = layout.boxes.get(SLOT) ?? null;

  // Where what is dragged to the point would go: a node moved, only on a
  // node; a new one, also by the nearest node off them
  const targetAt = (point: Point, moved: number | null): DropTarget | null => {
    if (slot && (moved === null || (point.x >= slot.x && point.x <= slot.x + slot.width && point.y >= slot.y && point.y <= slot.y + slot.height))) {
      return { parent: 0, index: 0, mode: 'into', node: 0 };
    }
    return moved === null ? newNodeTarget(graph, boxes, point, vertical) : dropTarget(graph, boxes, point, moved, vertical);
  };

  // The node tapped just before, no longer it
  const tappedBefore = (): { node: number; at: Point } | null => {
    const last = lastTap.current;
    lastTap.current = null;
    return last && performance.now() - last.time < DOUBLE_TAP_MS ? last : null;
  };

  const target = drag?.target ?? null;
  // Beside a node: a bar in the gap
  let bar: Box | null = null;
  if (target && target.mode !== 'into') {
    const box = layout.boxes.get(target.node)!;
    const gap = GAPS.siblings / 2;
    bar = vertical
      ? { x: target.mode === 'before' ? box.x - gap - 2 : box.x + box.width + gap - 2, y: box.y, width: 4, height: box.height }
      : { x: box.x, y: target.mode === 'before' ? box.y - gap - 2 : box.y + box.height + gap - 2, width: box.width, height: 4 };
  }
  const moved = drag?.node == null ? undefined : layout.boxes.get(drag.node);

  return {
    layout,
    links,
    slot,
    dropIntoSlot: slot !== null && target?.node === 0,
    bar,
    cards: [...boxes].map(([index, box]) => ({
      index,
      box,
      selected: nodes[index].key === selected,
      folded: children[index].length === 0 || index === 0 ? -1 : folded.has(nodes[index].key) ? counts[index] - 1 : 0,
      dropInto: target?.mode === 'into' && target.node === index && index !== 0,
      dragged: drag?.node === index,
    })),
    ghost:
      drag && drag.node !== null && drag.at && moved
        ? { index: drag.node, box: { ...moved, x: drag.at.x - moved.width / 2, y: drag.at.y - moved.height / 2 }, goes: target !== null }
        : null,
    dragging: drag !== null,
    shownAs(node) {
      let shown = node;
      for (let parent = nodes[node].parent; parent >= 0; parent = nodes[parent].parent) {
        if (folded.has(nodes[parent].key)) {
          shown = parent;
        }
      }
      return shown;
    },
    tap(view, touched, at) {
      const before = tappedBefore();
      // The view may have brought it elsewhere since, for its properties
      if (before && !touched?.fold && (before.node === touched?.node || Math.hypot(at.x - before.at.x, at.y - before.at.y) < DOUBLE_TAP_PX)) {
        onOpen(nodes[before.node].key);
      } else if (!touched) {
        onSelect(null);
      } else if (touched.fold) {
        view.keepInPlace(touched.node);
        onFold(nodes[touched.node].key);
      } else {
        lastTap.current = { node: touched.node, time: performance.now(), at };
        onSelect(nodes[touched.node].key);
      }
    },
    tapAgain() {
      const before = tappedBefore();
      if (before) {
        onOpen(nodes[before.node].key);
      }
    },
    startDrag(node) {
      // Not the tree itself
      if (node === null || node <= 0) {
        return false;
      }
      setDrag({ node, target: null, at: null });
      return true;
    },
    dragTo: (point) => setDrag((current) => current && { ...current, target: targetAt(point, current.node), at: point }),
    drop(point) {
      const node = drag?.node ?? null;
      setDrag(null);
      const goes = point && node !== null ? targetAt(point, node) : null;
      if (node !== null && goes) {
        onMove(nodes[node].key, goes);
      }
    },
    dragNew(point, over) {
      const goes = point ? targetAt(point, null) : null;
      setDrag(over ? { node: null, target: goes, at: null } : null);
      return goes;
    },
  };
}

// The view goes to the nodes asked for
export function useEditorFocus<Target>(
  view: GraphView<Target>,
  { shownAs }: Pick<EditorGraphView, 'shownAs'>,
  { graph, selected, focus, fitRequest, covered }: EditorGraphProps,
): void {
  const reveal = (key: number | undefined) => {
    const node = graph.nodes.findIndex((each) => each.key === key);
    if (node >= 0) {
      view.reveal([shownAs(node)], false);
    }
  };
  // Only when asked, not when the functions change
  useEffect(() => reveal(focus?.key), [focus]);

  useEffect(() => {
    if (selected !== null && covered > 0) {
      reveal(selected);
    }
  }, [selected, covered]);

  useEffect(() => {
    if (fitRequest > 0) {
      view.fit(true);
    }
  }, [fitRequest]);
}
