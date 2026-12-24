// The tree as a graph, but for its drawing: where its nodes go (layout.ts),
// and which are lit, folded or shown, for the page (BehaviorTreeGraph.tsx)
// and phones (mobile/src/widgets/behavior_tree)

import { useCallback, useEffect, useMemo, useState } from 'react';

import type { BtNode } from '../../../shared/protocol.ts';
import type { GraphView } from './graph_view.ts';
import { layoutTree, type Direction, type Size, type TreeLayout } from './layout.ts';
import { activeNodes, shownAs, subtreeSizes, type Model } from './model.ts';

// The nodes' (.bt-node in styles.css, NodeCard on phones)
export const NODE_HEIGHT = 40;
export const PORT_HEIGHT = 15;
export const PORTS_PADDING = 11;
// Around the labels: padding, icon and gap, border
const LABEL_EXTRA = 45;
const MIN_WIDTH = 88;
const MAX_WIDTH = 240;
const MAX_PORTS_WIDTH = 320;
export const GAPS = { siblings: 18, levels: 46 };

// Of the text of a node: its type (12 px, semibold), its name (11 px), its
// ports (10.5 px, monospaced)
export type TextWidth = (text: string, of: 'type' | 'name' | 'ports') => number;

// Each node's size: its labels, and its ports if shown
export function nodeSizes(nodes: Pick<BtNode, 'name' | 'type' | 'ports'>[], showPorts: boolean, textWidth: TextWidth): Size[] {
  return nodes.map(({ name, type, ports }) => {
    const label = Math.max(textWidth(type, 'type'), name === type ? 0 : textWidth(name, 'name'));
    const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.ceil(label + LABEL_EXTRA)));
    const shown = showPorts ? Object.entries(ports) : [];
    if (shown.length === 0) {
      return { width, height: NODE_HEIGHT };
    }
    const widest = Math.max(...shown.map(([key, value]) => textWidth(`${key}  ${value}`, 'ports')));
    return {
      width: Math.max(width, Math.min(MAX_PORTS_WIDTH, Math.ceil(widest + 24))),
      height: NODE_HEIGHT + shown.length * PORT_HEIGHT + PORTS_PADDING,
    };
  });
}

export interface GraphProps {
  model: Model;
  direction: Direction;
  showPorts: boolean;
  folded: ReadonlySet<number>;
  selected: number | null;
  follow: boolean;
  // Brings the node into view, whenever seq changes
  focus: { node: number; seq: number } | null;
  // Fits the whole tree, whenever it changes
  fitRequest: number;
  // Of the right side, what the details cover: nodes are brought beside them
  covered: number;
  onSelect: (node: number | null) => void;
  onFold: (node: number) => void;
  // The user moved the view
  onPan: () => void;
}

// Nodes that run for less than this are not followed: those run again and
// again, e.g. a planner at 1 Hz, would move the view back and forth
const SETTLED_MS = 500;

// The nodes to bring into view (useTreeGraph's active): the latest that stayed
export function useFollowed(active: string): string {
  const [followed, setFollowed] = useState(active);
  useEffect(() => {
    const timer = setTimeout(() => setFollowed(active), SETTLED_MS);
    return () => clearTimeout(timer);
  }, [active]);
  return followed;
}

// A node as it is drawn
export interface GraphNode {
  index: number;
  // Its children: -1 none, 0 shown, else folded away, how many nodes they are
  folded: number;
  // Folded away, one of its children runs
  foldedRunning: boolean;
}

export interface TreeGraph {
  root: number | undefined;
  layout: TreeLayout;
  nodes: GraphNode[];
  // The nodes running, their links lit: 1,4,7
  running: string;
  // Those at the end of the running branch, as they are shown
  active: string;
}

export function useTreeGraph({ model, direction, showPorts, folded }: GraphProps, textWidth: TextWidth): TreeGraph {
  const { nodes, treeSize, children, states } = model;
  const roots = useMemo(() => nodes.slice(0, treeSize).flatMap((node, index) => (node.parent < 0 ? [index] : [])), [nodes, treeSize]);
  const sizes = useMemo(() => nodeSizes(nodes.slice(0, treeSize), showPorts, textWidth), [nodes, treeSize, showPorts, textWidth]);
  const layout = useMemo(
    () => layoutTree(roots, (node) => (folded.has(node) ? [] : children[node]), (node) => sizes[node], direction, GAPS),
    [roots, children, folded, sizes, direction],
  );
  const counts = useMemo(() => subtreeSizes({ nodes, treeSize }), [nodes, treeSize]);
  const runs = (node: number) => states[node]?.status === 'RUNNING';
  return {
    root: roots[0],
    layout,
    nodes: [...layout.boxes.keys()].map((index) => ({
      index,
      folded: children[index].length === 0 ? -1 : folded.has(index) ? counts[index] - 1 : 0,
      foldedRunning: folded.has(index) && children[index].some(runs),
    })),
    running: states.flatMap((_, node) => (node < treeSize && runs(node) ? [node] : [])).join(','),
    active: activeNodes(model, (node) => shownAs(model, folded, node))
      .filter((node) => node < treeSize)
      .join(','),
  };
}

// The view goes where the running nodes, or those asked for, are
export function useGraphFocus<Target>(
  graph: GraphView<Target>,
  { layout, active }: TreeGraph,
  { model, folded, selected, follow, focus, fitRequest, covered }: GraphProps,
): void {
  const shown = useCallback((node: number) => shownAs(model, folded, node), [model, folded]);
  const followed = useFollowed(active);
  // Followed, the view is the user's: a new layout keeps it
  useEffect(() => {
    if (follow && followed) {
      graph.reveal(followed.split(',').map(Number), false);
    }
  }, [follow, followed, layout, covered, graph]);

  // Only when asked, not when the functions change
  useEffect(() => {
    if (focus) {
      graph.reveal([shown(focus.node)], true);
    }
  }, [focus]);

  // Selected here, maybe where its details come
  useEffect(() => {
    if (selected !== null && covered > 0) {
      graph.reveal([shown(selected)], false);
    }
  }, [selected, covered]);

  useEffect(() => {
    if (fitRequest > 0) {
      graph.fit(true);
    }
  }, [fitRequest]);
}
