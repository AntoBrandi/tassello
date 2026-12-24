// The tree as a list (src/client/widgets/behavior_tree/BehaviorTreeList.tsx):
// a node per row, under its parent, with its status in words and its counts

import { memo, useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, View, type FlatList } from 'react-native';

import type { BtNode, BtNodeState } from '../../../../src/shared/protocol.ts';
import { ChevronDownIcon, ChevronRightIcon } from '../../../../src/client/icons.tsx';
import { kindLabel } from '../../../../src/client/widgets/behavior_tree/kinds.ts';
import {
  activeNodes,
  listRows,
  rowStatus,
  shownAs,
  tonesOf,
  type ListRow,
  type Model,
} from '../../../../src/client/widgets/behavior_tree/model.ts';
import { useFollowed } from '../../../../src/client/widgets/behavior_tree/tree_graph.ts';
import { List, Words } from '../../parts.tsx';
import { Icon } from '../../svg.tsx';
import { faded, useTheme } from '../../theme.ts';
import { KindIcon, treeColor } from './parts.tsx';

const ROW = 46;
const INDENT = 11;
// Deeper nodes are no further in: their names need the room
const MAX_INDENT = 11 * INDENT;

interface RowProps extends ListRow {
  node: BtNode;
  depth: number;
  state: BtNodeState | undefined;
  selected: boolean;
  // For the running ones' durations; 0 for the others, which do not tick
  now: number;
  onSelect: (node: number) => void;
  onFold: (node: number) => void;
}

const Row = memo(function Row({ index, node, depth, state, selected, folded, now, onSelect, onFold }: RowProps) {
  const theme = useTheme();
  const { tone, result } = tonesOf(state);
  const color = treeColor(theme, tone);
  const status = rowStatus(state, now);
  return (
    <View
      style={[
        styles.row,
        { paddingLeft: Math.min(MAX_INDENT, depth * INDENT) },
        { backgroundColor: selected ? theme.accentSoft : tone === 'running' ? faded(theme.warning, 0.1) : undefined },
      ]}
    >
      {folded >= 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={folded === 0 ? `Fold ${node.name}` : `Unfold ${node.name}, ${folded} nodes`}
          accessibilityState={{ expanded: folded === 0 }}
          hitSlop={{ left: 12 }}
          style={styles.fold}
          onPress={() => onFold(index)}
        >
          <Icon of={folded === 0 ? ChevronDownIcon : ChevronRightIcon} size={14} color={theme.textMuted} />
        </Pressable>
      ) : (
        <View style={styles.fold} />
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${kindLabel(node)}: ${node.type}${node.name === node.type ? '' : ` “${node.name}”`}${status && ` · ${status}`}`}
        style={styles.main}
        onPress={() => onSelect(index)}
      >
        <View style={[styles.dot, { backgroundColor: result ? faded(treeColor(theme, result), 0.5) : state?.status ? color : theme.border }]} />
        <KindIcon node={node} color={tone === 'idle' ? theme.textMuted : color} />
        <View style={styles.labels}>
          <Words bold lines={1}>
            {node.type}
          </Words>
          {node.name !== node.type && (
            <Words size={11.5} tone="muted" lines={1}>
              {node.name}
            </Words>
          )}
        </View>
        <View style={styles.status}>
          <Words size={11.5} style={[styles.figures, { color }]}>
            {status}
          </Words>
          {state && state.successes + state.failures > 0 && (
            <View style={styles.counts}>
              <Words size={11} tone="success" style={styles.figures}>
                ✓{state.successes}
              </Words>
              <Words size={11} tone="danger" style={styles.figures}>
                ✗{state.failures}
              </Words>
            </View>
          )}
        </View>
      </Pressable>
    </View>
  );
});

export function TreeList({ model, folded, selected, follow, now, onSelect, onFold }: {
  model: Model;
  folded: ReadonlySet<number>;
  selected: number | null;
  follow: boolean;
  now: number;
  onSelect: (node: number) => void;
  onFold: (node: number) => void;
}) {
  const { nodes, treeSize, children, depths, states } = model;
  // null: the heading of the nodes that are not in the tree's file
  const rows = useMemo(() => {
    const all: (ListRow | null)[] = listRows({ nodes, treeSize, children }, folded);
    const others = all.findIndex((row) => row !== null && row.index >= treeSize);
    return others > 0 ? [...all.slice(0, others), null, ...all.slice(others)] : all;
  }, [nodes, treeSize, children, folded]);

  // The running node at the end of the branch, scrolled to
  const list = useRef<FlatList<ListRow | null>>(null);
  const seen = useRef({ top: 0, height: 0 });
  const [followed] = useFollowed(activeNodes(model, (node) => shownAs(model, folded, node)).join(',')).split(',');
  const at = rows.findIndex((row) => row !== null && String(row.index) === followed);
  useEffect(() => {
    const { top, height } = seen.current;
    if (!follow || at < 0 || height === 0) {
      return;
    }
    if (at * ROW < top) {
      list.current?.scrollToOffset({ offset: at * ROW, animated: true });
    } else if ((at + 1) * ROW > top + height) {
      list.current?.scrollToOffset({ offset: (at + 1) * ROW - height, animated: true });
    }
  }, [follow, at]);

  return (
    <List
      ref={list}
      data={rows}
      extraData={[model, now, selected]}
      keyExtractor={(row) => (row ? String(row.index) : 'others')}
      getItemLayout={(_, index) => ({ length: ROW, offset: ROW * index, index })}
      scrollEventThrottle={50}
      onScroll={({ nativeEvent }) => {
        seen.current.top = nativeEvent.contentOffset.y;
      }}
      onLayout={({ nativeEvent }) => {
        seen.current.height = nativeEvent.layout.height;
      }}
      renderItem={({ item }) =>
        item === null ? (
          <Words size={11} bold tone="muted" style={styles.heading}>
            NOT IN THE TREE FILE
          </Words>
        ) : (
          <Row
            {...item}
            node={nodes[item.index]}
            depth={depths[item.index]}
            state={states[item.index]}
            selected={selected === item.index}
            now={states[item.index]?.status === 'RUNNING' ? now : 0}
            onSelect={onSelect}
            onFold={onFold}
          />
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', height: ROW },
  heading: { height: ROW, paddingHorizontal: 12, lineHeight: ROW, letterSpacing: 0.6 },
  fold: { alignItems: 'center', justifyContent: 'center', width: 34, height: ROW },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: ROW, paddingRight: 12 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  labels: { flex: 1 },
  status: { alignItems: 'flex-end' },
  counts: { flexDirection: 'row', gap: 6 },
  figures: { fontVariant: ['tabular-nums'] },
});
