// The page's Behavior Tree Inspector (src/client/widgets/behavior_tree/
// behavior_tree.ts), drawn natively: its details, transitions and recordings
// are in sheets

import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  CloseIcon,
  FilmIcon,
  FitIcon,
  HistoryIcon,
  ListIcon,
  NavigationIcon,
  RecordIcon,
  TreeIcon,
} from '../../../src/client/icons.tsx';
import { behaviorTree, useBehaviorTree, type BehaviorTreeConfig } from '../../../src/client/widgets/behavior_tree/behavior_tree.ts';
import { duration } from '../../../src/client/widgets/behavior_tree/model.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Message } from '../panels/Reached.tsx';
import { IconButton, Toolbar, Words } from '../parts.tsx';
import { RobotFiles } from '../robot_files.tsx';
import { useTheme } from '../theme.ts';
import { treeColor } from './behavior_tree/parts.tsx';
import { TreeGraph } from './behavior_tree/TreeGraph.tsx';
import { TreeList } from './behavior_tree/TreeList.tsx';
import { NodeSheet, RecordTreeSheet, TransitionsSheet } from './behavior_tree/TreeSheets.tsx';
import { PlaybackControls } from './rosbags/Playback.tsx';

function BehaviorTreeWidget({ config }: WidgetProps<BehaviorTreeConfig>) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const shown = useBehaviorTree(config, width);
  const { topic, model, view, follow, setFollow, selected, select, clock, line, bag, playback, recording } = shown;
  const [sheet, setSheet] = useState<'transitions' | 'record' | 'bags' | null>(null);
  const close = () => setSheet(null);

  const views = { model, folded: shown.folded, selected, follow, onSelect: select, onFold: shown.fold };
  const lineColor = line.tone === 'error' ? theme.danger : treeColor(theme, line.tone);
  return (
    <View style={styles.fills} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      <Toolbar style={styles.tools}>
        <IconButton icon={TreeIcon} label="As a graph" on={view === 'graph'} disabled={!shown.hasTree} onPress={() => shown.setView('graph')} />
        <IconButton icon={ListIcon} label="As a list" on={view === 'list'} onPress={() => shown.setView('list')} />
        <View style={styles.fills} />
        {view === 'graph' && <IconButton icon={FitIcon} label="Fit the tree" onPress={shown.fit} />}
        <IconButton icon={NavigationIcon} label="Follow the running nodes" on={follow} onPress={() => setFollow(!follow)} />
        <IconButton icon={HistoryIcon} label="The latest transitions" onPress={() => setSheet('transitions')} />
        {!bag && (
          <IconButton
            icon={RecordIcon}
            label={recording ? 'Stop recording' : 'Record the log'}
            tone={recording ? 'danger' : 'muted'}
            disabled={!topic}
            onPress={() => (recording ? void shown.stopRecording() : setSheet('record'))}
          />
        )}
        <IconButton
          icon={FilmIcon}
          label={bag ? 'Back to the live log' : 'Play a rosbag back'}
          on={bag !== null}
          onPress={() => (bag ? shown.play(null) : setSheet('bags'))}
        />
      </Toolbar>
      {shown.banners.map((banner) => (
        <Words
          key={banner.text}
          size={12}
          bold
          lines={3}
          title={banner.title}
          tone={banner.tone === 'error' ? 'danger' : 'warning'}
          style={styles.banner}
        >
          {banner.text}
        </Words>
      ))}
      <View style={styles.fills}>
        {shown.message !== null ? (
          <Message text={shown.message} />
        ) : view === 'graph' ? (
          <TreeGraph
            {...views}
            direction={config.direction}
            showPorts={config.showPorts}
            focus={shown.focus}
            fitRequest={shown.fitRequest}
            // The details' sheet is over the panel
            covered={0}
            onPan={() => setFollow(false)}
          />
        ) : (
          <TreeList {...views} now={clock} />
        )}
      </View>
      {bag && playback && (
        <View style={[styles.playback, { borderColor: theme.border }]}>
          <PlaybackControls {...playback}>
            <IconButton icon={CloseIcon} label="Back to the live log" onPress={() => shown.play(null)} />
          </PlaybackControls>
        </View>
      )}
      <View style={[styles.line, { borderColor: theme.border }]}>
        <View style={[styles.dot, { backgroundColor: lineColor }]} />
        <Words size={12} lines={2} tone={line.tone === 'error' ? 'danger' : 'muted'} style={styles.fills}>
          {line.text}
        </Words>
        {recording && !bag && (
          <Words size={11} bold tone="danger" title={`Recording into ${recording.path}`}>
            REC {duration(shown.now - recording.since)}
          </Words>
        )}
      </View>
      {sheet === 'transitions' && <TransitionsSheet model={model} onSelect={(node) => (close(), shown.show(node))} onClose={close} />}
      {selected !== null && sheet === null && (
        <NodeSheet model={model} index={selected} now={clock} onSelect={shown.show} onClose={() => select(null)} />
      )}
      {sheet === 'record' && <RecordTreeSheet topic={topic} folder={config.recordFolder} onRecording={shown.recorded} onClose={close} />}
      {sheet === 'bags' && (
        <RobotFiles
          kind="bag"
          start={shown.bagsFrom}
          onChoose={(path) => {
            close();
            shown.play(path);
          }}
          onClose={close}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  tools: { flexWrap: 'nowrap', gap: 2 },
  banner: { paddingHorizontal: 12, paddingVertical: 5 },
  playback: { paddingHorizontal: 12, borderTopWidth: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28, paddingHorizontal: 12, paddingVertical: 4, borderTopWidth: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});

export const behaviorTreeWidget = defineWidget<BehaviorTreeConfig>({ ...behaviorTree, component: BehaviorTreeWidget });
