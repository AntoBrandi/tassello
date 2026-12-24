// The behavior tree editor's graph (src/client/widgets/behavior_tree/
// editor_graph.ts): touch a node to select it, twice to edit it or to open its
// tree, hold it and drag to move it with its children: into a node, or beside
// one. Drag the rest to pan, pinch to zoom.

import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { useEditorFocus, useEditorGraph, type EditorCard, type EditorGraphProps } from '../../../../src/client/widgets/behavior_tree/editor_graph.ts';
import type { GraphNode } from '../../../../src/client/widgets/behavior_tree/editor_model.ts';
import { kindLabel } from '../../../../src/client/widgets/behavior_tree/kinds.ts';
import { TreeIcon } from '../../../../src/client/icons.tsx';
import { Words } from '../../parts.tsx';
import { Icon } from '../../svg.tsx';
import { faded, useTheme } from '../../theme.ts';
import { usePanZoom } from './pan_zoom.ts';
import { FoldMark, GraphFrame, Links, NodeHead, NodePorts, nodeTextWidth } from './TreeGraph.tsx';

interface CardProps extends EditorCard {
  node: GraphNode;
  showPorts: boolean;
  vertical: boolean;
  onSelect: (key: number) => void;
  onFold: (key: number) => void;
}

const Card = memo(function Card({ node, box, selected, showPorts, vertical, folded, dropInto, dragged, onSelect, onFold }: CardProps) {
  const theme = useTheme();
  const tree = node.kind === null;
  const wrong = node.problems.length > 0;
  const label = tree
    ? `The tree ${node.name || 'without a name'}`
    : `${kindLabel(node)}: ${node.type}${node.name === node.type ? '' : ` “${node.name}”`}`;
  const border = dropInto ? theme.accent : wrong ? theme.danger : theme.borderStrong;
  return (
    <>
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={[label, node.from === null && 'Not in the node libraries', ...node.problems].filter(Boolean).join('. ')}
        accessibilityState={{ selected }}
        onAccessibilityTap={() => onSelect(node.key)}
        style={[
          styles.node,
          { left: box.x, top: box.y, width: box.width, height: box.height },
          { borderColor: border, backgroundColor: tree ? theme.surface3 : theme.surface2 },
          node.from === null && styles.unknown,
          dragged && styles.dragged,
        ]}
      >
        {dropInto && <View style={[styles.over, { backgroundColor: faded(theme.accent, 0.2) }]} />}
        <NodeHead
          node={tree ? { kind: 'subtree', type: 'BehaviorTree', name: node.name || 'Unnamed' } : { ...node, kind: node.kind! }}
          icon={tree ? <Icon of={TreeIcon} size={14} color={theme.accent} /> : undefined}
          color={theme.textMuted}
        >
          {wrong && (
            <Words size={11} bold style={[styles.problem, { backgroundColor: theme.dangerStrong }]}>
              !
            </Words>
          )}
        </NodeHead>
        {showPorts && !tree && <NodePorts ports={Object.entries(node.ports)} />}
        {selected && <View style={[styles.selected, { borderColor: theme.accent }]} />}
      </View>
      {folded >= 0 && <FoldMark box={box} vertical={vertical} folded={folded} name={node.name} onFold={() => onFold(node.key)} />}
    </>
  );
});

export function EditorGraph(props: Omit<EditorGraphProps, 'covered'>) {
  const theme = useTheme();
  const { graph, version, direction, showPorts, onSelect, onFold } = props;
  const vertical = direction === 'vertical';
  const { nodes, children } = graph;
  // The properties' sheet is over the panel
  const all = { ...props, covered: 0 };
  const shown = useEditorGraph(all, nodeTextWidth);
  const { layout, slot, bar, ghost } = shown;
  const view = usePanZoom({
    layout,
    root: 0,
    vertical,
    version,
    folds: (node) => node > 0 && children[node].length > 0,
    onTap: (touched, at) => shown.tap(view.graph, touched, at),
    onPan: () => {},
    holdToDrag: true,
    onDragStart: (touched) => {
      const held = !!touched && !touched.fold && shown.startDrag(touched.node);
      if (held) {
        onSelect(nodes[touched.node].key);
      }
      return held;
    },
    onDragMove: shown.dragTo,
    onDragEnd: shown.drop,
  });
  useEditorFocus(view.graph, shown, all);

  return (
    <GraphFrame {...view} size={layout}>
      <Links links={shown.links} running="" vertical={vertical} />
      {slot && (
        <View style={[styles.slot, { left: slot.x, top: slot.y, width: slot.width, height: slot.height, borderColor: theme.borderStrong }]}>
          <Words size={12} tone="muted">
            Add a node
          </Words>
        </View>
      )}
      {shown.cards.map((card) => (
        <Card
          key={nodes[card.index].key}
          {...card}
          node={nodes[card.index]}
          showPorts={showPorts}
          vertical={vertical}
          onSelect={onSelect}
          onFold={onFold}
        />
      ))}
      {bar && <View style={[styles.bar, { left: bar.x, top: bar.y, width: bar.width, height: bar.height, backgroundColor: theme.accent }]} />}
      {ghost && (
        <View
          pointerEvents="none"
          style={[
            styles.node,
            styles.ghost,
            // Above the finger, which hides where it goes
            { left: ghost.box.x, top: ghost.box.y - ghost.box.height - 10, width: ghost.box.width, height: ghost.box.height },
            { borderColor: ghost.goes ? theme.accent : theme.borderStrong, backgroundColor: theme.surface2, opacity: ghost.goes ? 0.9 : 0.6 },
          ]}
        >
          <NodeHead node={{ ...nodes[ghost.index], kind: nodes[ghost.index].kind! }} color={theme.textMuted} />
        </View>
      )}
    </GraphFrame>
  );
}

const styles = StyleSheet.create({
  node: { position: 'absolute', borderWidth: 1, borderRadius: 8 },
  unknown: { borderStyle: 'dashed' },
  dragged: { opacity: 0.4 },
  over: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 7 },
  selected: { position: 'absolute', left: -5, top: -5, right: -5, bottom: -5, borderWidth: 2, borderRadius: 12 },
  problem: { overflow: 'hidden', width: 16, height: 16, borderRadius: 8, lineHeight: 16, textAlign: 'center', includeFontPadding: false, color: '#fff' },
  slot: { position: 'absolute', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderRadius: 8 },
  bar: { position: 'absolute', borderRadius: 2 },
  ghost: { elevation: 8 },
});
