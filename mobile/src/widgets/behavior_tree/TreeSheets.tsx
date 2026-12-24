// What the behavior tree inspector shows over the tree: a node's details, the
// latest transitions, a recording to start

import { Pressable, StyleSheet, View } from 'react-native';

import { ArrowRightIcon } from '../../../../src/client/icons.tsx';
import { RECORDING_HINT, useTreeRecording, type TreeRecordingProps } from '../../../../src/client/widgets/behavior_tree/behavior_tree.ts';
import { kindLabel } from '../../../../src/client/widgets/behavior_tree/kinds.ts';
import {
  clockTime,
  isEntry,
  nodeDetails,
  nodeLabel,
  type LoggedTransition,
  type Model,
} from '../../../../src/client/widgets/behavior_tree/model.ts';
import { Button, List, Words } from '../../parts.tsx';
import { Sheet } from '../../sheet.tsx';
import { Icon } from '../../svg.tsx';
import { useTheme } from '../../theme.ts';
import { AdvancedOptions, BagPathField } from '../rosbags/RecordOptions.tsx';
import { KindIcon, StatusPill } from './parts.tsx';

function Transition({ transition: { time, from, to } }: { transition: LoggedTransition }) {
  const theme = useTheme();
  return (
    <View style={styles.transition}>
      <Words mono size={12} tone="muted" style={styles.fills}>
        {clockTime(time)}
      </Words>
      <StatusPill status={from} />
      <Icon of={ArrowRightIcon} size={12} color={theme.textMuted} />
      <StatusPill status={to} />
    </View>
  );
}

export function NodeSheet({ model, index, now, onSelect, onClose }: {
  model: Model;
  index: number;
  now: number;
  onSelect: (node: number) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const { node, state, ancestors, since, ports, recent } = nodeDetails(model, index, now);
  return (
    <Sheet title={node.type} open onClose={onClose}>
      <View style={styles.beside}>
        <KindIcon node={node} size={16} color={theme.textMuted} />
        <Words tone="muted" style={styles.shrinks}>
          {node.name !== node.type ? `${node.name} · ` : ''}
          {kindLabel(node)}
        </Words>
      </View>
      {ancestors.length > 0 && (
        <View accessibilityLabel="Its parents" style={styles.path}>
          {ancestors.map((ancestor) => (
            <Pressable
              key={ancestor}
              accessibilityRole="button"
              style={({ pressed }) => [styles.parent, { backgroundColor: theme.surface3, opacity: pressed ? 0.6 : 1 }]}
              onPress={() => onSelect(ancestor)}
            >
              <Words size={12} lines={1}>
                {model.nodes[ancestor].name}
              </Words>
            </Pressable>
          ))}
        </View>
      )}
      <View style={styles.beside}>
        {state?.status ? <StatusPill status={state.status} /> : <Words bold>Unknown</Words>}
        <Words tone="muted">{since}</Words>
      </View>
      {state?.result && (
        <View style={styles.beside}>
          <Words tone="muted">Last result</Words>
          <StatusPill status={state.result} />
        </View>
      )}
      <Words>
        {state?.changes ?? 0} transitions · <Words tone="success">{state?.successes ?? 0} successes</Words> ·{' '}
        <Words tone="danger">{state?.failures ?? 0} failures</Words>
      </Words>
      {ports.length > 0 && <Words bold>Ports</Words>}
      {ports.map(([key, value]) => (
        <View key={key} style={styles.port}>
          <Words mono size={12} tone="muted">
            {key}
          </Words>
          <Words mono size={12} selectable tone={isEntry(value) ? 'accent' : 'plain'} style={styles.shrinks}>
            {value}
          </Words>
        </View>
      ))}
      <Words bold>Latest transitions</Words>
      {recent.length > 0 ? recent.map((each) => <Transition key={each.id} transition={each} />) : <Words tone="muted">None seen</Words>}
    </Sheet>
  );
}

// Of all the nodes, the newest first
export function TransitionsSheet({ model, onSelect, onClose }: { model: Model; onSelect: (node: number) => void; onClose: () => void }) {
  const theme = useTheme();
  return (
    <Sheet title="Latest transitions" open tall onClose={onClose}>
      <List
        data={[...model.transitions].reverse()}
        keyExtractor={({ id }) => String(id)}
        // Scrolled away from the newest, what is read stays there
        maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 20 }}
        ListEmptyComponent={<Words tone="muted" style={styles.logged}>No transition yet</Words>}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [styles.logged, { borderColor: theme.border, opacity: pressed ? 0.6 : 1 }]}
            onPress={() => onSelect(item.node)}
          >
            <Words bold lines={1}>
              {nodeLabel(model.nodes[item.node])}
            </Words>
            <Transition transition={item} />
          </Pressable>
        )}
      />
    </Sheet>
  );
}

export function RecordTreeSheet(props: TreeRecordingProps) {
  const { topic, onClose } = props;
  const { path, setPath, options, setOptions, starting, error, ready, start } = useTreeRecording(props);
  return (
    <Sheet
      title="Record the tree’s log"
      open
      onClose={onClose}
      footer={<Button kind="primary" label={starting ? 'Starting…' : 'Record'} disabled={!ready} onPress={() => void start()} />}
    >
      <Words tone="muted">
        A rosbag of{' '}
        <Words mono size={12.5}>
          {topic}
        </Words>
        , {RECORDING_HINT}
      </Words>
      <BagPathField path={path} onChange={setPath} />
      <AdvancedOptions options={options} capabilities={null} onChange={setOptions} />
      {error && <Words tone="danger">{error}</Words>}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  shrinks: { flexShrink: 1 },
  beside: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  path: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  parent: { justifyContent: 'center', minHeight: 32, paddingHorizontal: 10, borderRadius: 8 },
  port: { flexDirection: 'row', gap: 10 },
  transition: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  logged: { gap: 3, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1 },
});
