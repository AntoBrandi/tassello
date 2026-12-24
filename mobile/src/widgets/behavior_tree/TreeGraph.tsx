// The tree as a graph (src/client/widgets/behavior_tree/tree_graph.ts): its
// nodes coloured by what they do now, the links to the running ones lit. Drag
// to pan, pinch to zoom, touch a node for its details, touch under a node to
// fold its children away.

import { memo, useEffect, useRef, type ReactNode } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { GestureDetector, type PanGesture } from 'react-native-gesture-handler';

import type { BtNode, BtNodeState } from '../../../../src/shared/protocol.ts';
import { kindLabel } from '../../../../src/client/widgets/behavior_tree/kinds.ts';
import type { Box, Link } from '../../../../src/client/widgets/behavior_tree/layout.ts';
import { isEntry, statusLabel, tonesOf } from '../../../../src/client/widgets/behavior_tree/model.ts';
import {
  NODE_HEIGHT,
  PORT_HEIGHT,
  useGraphFocus,
  useTreeGraph,
  type GraphNode,
  type GraphProps,
  type TextWidth,
} from '../../../../src/client/widgets/behavior_tree/tree_graph.ts';
import { textWidth } from '../../context2d.ts';
import { reducedMotion } from '../../motion.ts';
import { Words } from '../../parts.tsx';
import { faded, useTheme } from '../../theme.ts';
import { usePanZoom } from './pan_zoom.ts';
import { KindIcon, treeColor } from './parts.tsx';

const FONTS = { type: '600 12px sans-serif', name: '11px sans-serif', ports: '10.5px monospace' };

export const nodeTextWidth: TextWidth = (text, of) => textWidth(text, FONTS[of]);

const RING_MS = 500;

interface NodeCardProps extends GraphNode {
  node: BtNode;
  box: Box;
  state: BtNodeState | undefined;
  selected: boolean;
  showPorts: boolean;
  vertical: boolean;
  // By a screen reader: fingers are followed by the graph
  onSelect: (node: number) => void;
  onFold: (node: number) => void;
}

const NodeCard = memo(function NodeCard({
  index,
  node,
  box,
  state,
  selected,
  showPorts,
  vertical,
  folded,
  foldedRunning,
  onSelect,
  onFold,
}: NodeCardProps) {
  const theme = useTheme();
  const { tone, result } = tonesOf(state);
  const color = tone === 'idle' ? theme.borderStrong : treeColor(theme, tone);
  const label = `${kindLabel(node)}: ${node.type}${node.name === node.type ? '' : ` “${node.name}”`}${
    state?.status ? ` · ${statusLabel(state.status)}` : ''
  }`;
  return (
    <>
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected }}
        onAccessibilityTap={() => onSelect(index)}
        style={[
          styles.node,
          { left: box.x, top: box.y, width: box.width, height: box.height, backgroundColor: theme.surface2 },
          { borderColor: result ? faded(treeColor(theme, result), 0.5) : color },
          tone === 'skipped' && styles.skipped,
        ]}
      >
        <Ring changes={state?.changes ?? 0} color={treeColor(theme, result ?? tone)} />
        {tone !== 'idle' && tone !== 'skipped' && <View style={[styles.tint, { backgroundColor: faded(color, 0.16) }]} />}
        {tone === 'running' && <View style={[styles.glow, { borderColor: faded(color, 0.25) }]} />}
        {result && <View style={[styles.last, { backgroundColor: treeColor(theme, result) }]} />}
        <NodeHead node={node} color={tone === 'idle' ? theme.textMuted : color} />
        {showPorts && <NodePorts ports={Object.entries(node.ports)} />}
        {selected && <View style={[styles.selected, { borderColor: theme.accent }]} />}
      </View>
      {folded >= 0 && (
        <FoldMark
          box={box}
          vertical={vertical}
          folded={folded}
          color={foldedRunning ? theme.warning : undefined}
          name={node.name}
          onFold={() => onFold(index)}
        />
      )}
    </>
  );
});

// Of a node: its icon, its type, and its name if it has one of its own
export function NodeHead({ node, icon, color, children }: {
  node: Pick<BtNode, 'kind' | 'type' | 'name'>;
  // Instead of its kind's
  icon?: ReactNode;
  color: string;
  children?: ReactNode;
}) {
  return (
    <View style={styles.head}>
      {icon ?? <KindIcon node={node} color={color} />}
      <View style={styles.labels}>
        <Words size={12} bold lines={1} style={styles.type}>
          {node.type}
        </Words>
        {node.name !== node.type && (
          <Words size={11} tone="muted" lines={1} style={styles.name}>
            {node.name}
          </Words>
        )}
      </View>
      {children}
    </View>
  );
}

export function NodePorts({ ports }: { ports: [string, string][] }) {
  const theme = useTheme();
  if (ports.length === 0) {
    return null;
  }
  return (
    <View style={[styles.ports, { borderColor: theme.border }]}>
      {ports.map(([key, value]) => (
        <View key={key} style={styles.port}>
          <Words size={10.5} mono tone="muted" style={styles.portText}>
            {key}
          </Words>
          <Words size={10.5} mono lines={1} tone={isEntry(value) ? 'accent' : 'plain'} style={[styles.portText, styles.value]}>
            {value || '—'}
          </Words>
        </View>
      ))}
    </View>
  );
}

// Under the node, where its links start; beside it, left to right
export function FoldMark({ box, vertical, folded, color, name, onFold }: {
  box: Box;
  vertical: boolean;
  folded: number;
  color?: string;
  name: string;
  onFold: () => void;
}) {
  const theme = useTheme();
  const [x, y] = vertical ? [box.x + box.width / 2, box.y + box.height] : [box.x + box.width, box.y + box.height / 2];
  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={folded === 0 ? `Fold ${name}` : `Unfold ${name}`}
      onAccessibilityTap={onFold}
      style={[styles.markPlace, { left: x - MARK_PLACE / 2, top: y - MARK / 2 }]}
    >
      <Words
        size={11}
        bold
        style={[styles.mark, { color: color ?? theme.textMuted, borderColor: color ?? theme.borderStrong, backgroundColor: theme.surface }]}
      >
        {folded === 0 ? '−' : `+${folded}`}
      </Words>
    </View>
  );
}

// Around the node at every change, even one undone before the update came: a
// condition ticked. The nodes that change all the time ripple all the time.
function Ring({ changes, color }: { changes: number; color: string }) {
  const seen = useRef(changes);
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (changes !== seen.current) {
      seen.current = changes;
      if (!reducedMotion()) {
        fade.setValue(0.6);
        Animated.timing(fade, { toValue: 0, duration: RING_MS, useNativeDriver: true }).start();
      }
    }
  }, [changes, fade]);
  return <Animated.View style={[styles.ring, { borderColor: color, opacity: fade }]} />;
}

// The links, those to running nodes last: on top. Each is two views: down from
// the parent, and along to half the way; along, and down to the child.
export const Links = memo(function Links({ links, running, vertical }: { links: Link[]; running: string; vertical: boolean }) {
  const theme = useTheme();
  const lit = new Set(running ? running.split(',').map(Number) : []);
  const ordered = [...links.filter((link) => !lit.has(link.child)), ...links.filter((link) => lit.has(link.child))];
  return ordered.map((link) => {
    const on = lit.has(link.child);
    return <Elbow key={link.child} link={link} vertical={vertical} color={on ? theme.warning : theme.borderStrong} width={on ? 2.5 : 1.5} />;
  });
});

function Elbow({ link: { from, to, turn, radius }, vertical, color, width }: { link: Link; vertical: boolean; color: string; width: number }) {
  const half = width / 2;
  // Across the levels, and along them
  const [x1, y1, x2, y2] = vertical ? [from.x, from.y, to.x, to.y] : [from.y, from.x, to.y, to.x];
  const place = (left: number, top: number, right: number, bottom: number) =>
    vertical
      ? { left, top, width: right - left, height: bottom - top }
      : { left: top, top: left, width: bottom - top, height: right - left };
  if (radius === 0) {
    return <View style={[styles.link, place(x1 - half, y1, x1 + half, y2), { backgroundColor: color }]} />;
  }
  const middle = (x1 + x2) / 2;
  const toRight = x2 > x1;
  const curve = radius + half;
  // The sides drawn: of the parent's half, then of the child's
  const [side, otherSide] = vertical
    ? toRight
      ? (['Left', 'Right'] as const)
      : (['Right', 'Left'] as const)
    : toRight
      ? (['Top', 'Bottom'] as const)
      : (['Bottom', 'Top'] as const);
  const [end, start] = vertical ? (['Bottom', 'Top'] as const) : (['Right', 'Left'] as const);
  const corner = (along: string, across: string) => (vertical ? `border${along}${across}Radius` : `border${across}${along}Radius`);
  return (
    <>
      <View
        style={[
          styles.link,
          toRight ? place(x1 - half, y1, middle, turn + half) : place(middle, y1, x1 + half, turn + half),
          { borderColor: color, [`border${side}Width`]: width, [`border${end}Width`]: width, [corner(end, side)]: curve },
        ]}
      />
      <View
        style={[
          styles.link,
          toRight ? place(middle, turn - half, x2 + half, y2) : place(x2 - half, turn - half, middle, y2),
          { borderColor: color, [`border${otherSide}Width`]: width, [`border${start}Width`]: width, [corner(start, otherSide)]: curve },
        ]}
      />
    </>
  );
}

export function TreeGraph(props: GraphProps) {
  const { model, direction, showPorts, selected, onSelect, onFold, onPan } = props;
  const vertical = direction === 'vertical';
  const tree = useTreeGraph(props, nodeTextWidth);
  const { layout } = tree;
  const view = usePanZoom({
    layout,
    root: tree.root,
    vertical,
    version: model.version,
    folds: (node) => model.children[node].length > 0,
    onTap: (touched) => {
      if (touched?.fold) {
        view.graph.keepInPlace(touched.node);
        onFold(touched.node);
      } else {
        onSelect(touched?.node ?? null);
      }
    },
    onPan,
  });
  useGraphFocus(view.graph, tree, props);
  return (
    <GraphFrame {...view} size={layout}>
      <Links links={layout.links} running={tree.running} vertical={vertical} />
      {tree.nodes.map((each) => (
        <NodeCard
          key={each.index}
          {...each}
          node={model.nodes[each.index]}
          box={layout.boxes.get(each.index)!}
          state={model.states[each.index]}
          selected={selected === each.index}
          showPorts={showPorts}
          vertical={vertical}
          onSelect={onSelect}
          onFold={onFold}
        />
      ))}
    </GraphFrame>
  );
}

// The view, and in it the layer of the nodes, moved as a whole
export function GraphFrame({ gesture, transform, onLayout, size, children }: Omit<ReturnType<typeof usePanZoom>, 'graph'> & {
  gesture: PanGesture;
  size: { width: number; height: number };
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <GestureDetector gesture={gesture}>
      <View collapsable={false} style={[styles.view, { backgroundColor: theme.bg }]} onLayout={onLayout}>
        <Animated.View style={[styles.layer, { width: size.width, height: size.height, transform }]}>{children}</Animated.View>
      </View>
    </GestureDetector>
  );
}

const MARK = 18;
const MARK_PLACE = 60;

const styles = StyleSheet.create({
  view: { flex: 1, overflow: 'hidden' },
  layer: { position: 'absolute', left: 0, top: 0, transformOrigin: 'top left' },
  link: { position: 'absolute' },
  node: { position: 'absolute', borderWidth: 1, borderRadius: 8 },
  glow: { position: 'absolute', left: -4, top: -4, right: -4, bottom: -4, borderWidth: 3, borderRadius: 11 },
  skipped: { borderStyle: 'dashed', opacity: 0.6 },
  tint: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 7 },
  last: { position: 'absolute', left: 0, top: 6, bottom: 6, width: 3, borderRadius: 2 },
  selected: { position: 'absolute', left: -5, top: -5, right: -5, bottom: -5, borderWidth: 2, borderRadius: 12 },
  ring: { position: 'absolute', left: -7, top: -7, right: -7, bottom: -7, borderWidth: 6, borderRadius: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 7, height: NODE_HEIGHT - 2, paddingHorizontal: 10 },
  labels: { flexShrink: 1 },
  type: { lineHeight: 15, includeFontPadding: false },
  name: { lineHeight: 14, includeFontPadding: false },
  ports: { paddingHorizontal: 10, paddingTop: 4, borderTopWidth: 1 },
  port: { flexDirection: 'row', gap: 8, height: PORT_HEIGHT },
  portText: { lineHeight: PORT_HEIGHT, includeFontPadding: false },
  value: { flexShrink: 1 },
  markPlace: { position: 'absolute', alignItems: 'center', width: MARK_PLACE, height: MARK },
  mark: {
    minWidth: MARK,
    height: MARK,
    paddingHorizontal: 5,
    borderWidth: 1,
    borderRadius: MARK / 2,
    lineHeight: MARK - 3,
    textAlign: 'center',
    includeFontPadding: false,
  },
});
