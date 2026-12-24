// The page's Logs (src/client/widgets/logs), drawn natively: the newest at the
// bottom, two lines a message; the nodes, and a message whole, are in sheets

import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type FlatList, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import type { LogEntry } from '../../../src/shared/protocol.ts';
import {
  ArrowDownToLineIcon,
  BanIcon,
  CopyIcon,
  DownloadIcon,
  FilterIcon,
  MoreIcon,
  NodesIcon,
  PauseIcon,
  PlayIcon,
  TrashIcon,
} from '../../../src/client/icons.tsx';
import { copyMessage, logs, messages, useLogs, type LogsConfig } from '../../../src/client/widgets/logs/logs.ts';
import {
  clockTime,
  LEVELS,
  levelIndex,
  runningNode,
  shortCount,
  stampTime,
  type NodeInfo,
  type TimeFormat,
} from '../../../src/client/widgets/logs/model.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Item, SearchField } from '../fields.tsx';
import { Button, Dot, Fact, IconButton, List, Scroll, Toolbar, Words } from '../parts.tsx';
import { Sheet } from '../sheet.tsx';
import { Icon } from '../svg.tsx';
import { useTheme } from '../theme.ts';

const ROW = 40;

function LogsWidget({ config }: WidgetProps<LogsConfig>) {
  const theme = useTheme();
  const shown = useLogs(config);
  const { view, levels, chosen, details, line } = shown;
  const [sheet, setSheet] = useState<'nodes' | 'more' | null>(null);
  const [excluding, setExcluding] = useState(config.exclude !== '');
  const act = (what: () => void) => () => {
    setSheet(null);
    what();
  };
  return (
    <View style={styles.whole}>
      <Toolbar>
        {LEVELS.map(({ level, label, letter }, i) => (
          <Pressable
            key={level}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${view.levels[i]}`}
            accessibilityState={{ selected: levels.has(level) }}
            style={[styles.level, { backgroundColor: theme.surface3, opacity: levels.has(level) ? 1 : 0.4 }]}
            onPress={() => shown.toggleLevel(level, false)}
            // This level only
            onLongPress={() => shown.toggleLevel(level, true)}
          >
            <Words size={12} bold style={{ color: theme.levels[level] }}>
              {letter}
            </Words>
            <Words size={11.5}>{shortCount(view.levels[i])}</Words>
          </Pressable>
        ))}
        <View style={styles.space} />
        <IconButton
          icon={shown.paused ? PlayIcon : PauseIcon}
          size={34}
          on={shown.paused}
          label={shown.paused ? 'Resume' : 'Pause'}
          onPress={shown.togglePaused}
        />
        <IconButton icon={NodesIcon} size={34} on={chosen.size > 0} label="The nodes" onPress={() => setSheet('nodes')} />
        <IconButton icon={MoreIcon} size={34} label="More" onPress={() => setSheet('more')} />
        <View style={styles.filters}>
          <SearchField
            value={shown.include}
            onChange={shown.setInclude}
            placeholder={excluding ? 'Include…' : 'Filter…'}
            problem={!!shown.includeMatch.error}
            style={styles.filter}
          />
          {excluding && (
            <SearchField
              icon={BanIcon}
              value={shown.exclude}
              onChange={shown.setExclude}
              placeholder="Exclude…"
              problem={!!shown.excludeMatch.error}
              style={styles.filter}
            />
          )}
        </View>
      </Toolbar>
      <Messages
        key={shown.version}
        entries={view.shown}
        follow={shown.follow}
        time={config.time}
        showNode={shown.showNode}
        empty={shown.empty}
        onSelect={shown.select}
        onFollow={shown.setFollow}
      />
      <View style={[styles.line, { borderColor: theme.border }]}>
        <Dot tone={line.tone === 'error' ? 'danger' : line.tone === 'paused' || line.tone === 'waiting' ? 'warning' : line.tone === 'idle' ? 'muted' : 'success'} size={7} />
        <Words size={11.5} lines={1} tone={line.tone === 'error' ? 'danger' : 'muted'} style={styles.shrinks}>
          {line.text}
        </Words>
      </View>
      <Sheet title="Logs" open={sheet === 'more'} onClose={() => setSheet(null)}>
        <Item
          icon={<Icon of={BanIcon} color={theme.textMuted} />}
          label="Exclude some messages"
          help="Those containing a text"
          chosen={excluding}
          onPress={act(() => {
            setExcluding(!excluding);
            shown.setExclude('');
          })}
        />
        <Item icon={<Words mono>.*</Words>} label="Filter by regular expressions" chosen={shown.regex} onPress={act(shown.toggleRegex)} />
        <Item
          icon={<Icon of={DownloadIcon} color={theme.textMuted} />}
          label="Save the messages shown"
          disabled={view.shown.length === 0}
          onPress={act(shown.download)}
        />
        <Item
          icon={<Icon of={TrashIcon} color={theme.textMuted} />}
          label="Clear the messages"
          disabled={!shown.clear}
          onPress={act(() => shown.clear?.())}
        />
      </Sheet>
      <Sheet
        title="Nodes"
        tools={chosen.size > 0 && <Button label="Show all" onPress={() => shown.setChosen(new Set())} />}
        tall
        open={sheet === 'nodes'}
        onClose={() => setSheet(null)}
      >
        <List
          data={view.nodes}
          extraData={chosen}
          keyExtractor={(node) => node.name}
          contentContainerStyle={styles.nodes}
          ListEmptyComponent={
            <Words tone="muted" style={styles.empty}>
              No node yet
            </Words>
          }
          renderItem={({ item }) => <Node info={item} chosen={chosen.has(item.name)} onToggle={shown.toggleNode} />}
        />
      </Sheet>
      <Sheet
        title={details?.name ?? ''}
        tools={
          details && (
            <>
              <IconButton
                icon={FilterIcon}
                label="Only this node’s messages"
                onPress={() => {
                  shown.setChosen(new Set([details.name]));
                  shown.select(null);
                }}
              />
              <IconButton icon={CopyIcon} label="Copy" onPress={() => copyMessage(details)} />
            </>
          )
        }
        open={details !== undefined}
        onClose={() => shown.select(null)}
      >
        {details && <Details entry={details} running={shown.running} />}
      </Sheet>
    </View>
  );
}

// Upside down: the newest is the first, where the list is until it is
// scrolled; then what is read stays there as others come
function Messages({ entries, follow, time, showNode, empty, onSelect, onFollow }: {
  // Oldest first
  entries: LogEntry[];
  follow: boolean;
  time: TimeFormat;
  showNode: boolean;
  empty: string;
  onSelect: (seq: number) => void;
  onFollow: (follow: boolean) => void;
}) {
  const theme = useTheme();
  const list = useRef<FlatList<LogEntry>>(null);
  const newest = useMemo(() => entries.toReversed(), [entries]);
  const onScroll = useCallback(
    ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => onFollow(nativeEvent.contentOffset.y < ROW),
    [onFollow],
  );
  if (entries.length === 0) {
    return (
      <View style={styles.whole}>
        <Words tone="muted" style={styles.empty}>
          {empty}
        </Words>
      </View>
    );
  }
  return (
    <View style={styles.whole}>
      <List
        ref={list}
        inverted
        data={newest}
        keyExtractor={(entry) => `${entry.seq}`}
        getItemLayout={(_, index) => ({ length: ROW, offset: ROW * index, index })}
        maintainVisibleContentPosition={follow ? undefined : { minIndexForVisible: 0 }}
        initialNumToRender={20}
        windowSize={7}
        scrollEventThrottle={50}
        onScroll={onScroll}
        renderItem={({ item }) => <Message entry={item} time={time} showNode={showNode} onSelect={onSelect} />}
      />
      {!follow && (
        <IconButton
          icon={ArrowDownToLineIcon}
          label="Follow the newest"
          style={[styles.newest, { backgroundColor: theme.surface3, borderColor: theme.borderStrong }]}
          onPress={() => list.current?.scrollToOffset({ offset: 0, animated: false })}
        />
      )}
    </View>
  );
}

const Message = memo(function Message({ entry, time, showNode, onSelect }: {
  entry: LogEntry;
  time: TimeFormat;
  showNode: boolean;
  onSelect: (seq: number) => void;
}) {
  const theme = useTheme();
  const { level, tag } = LEVELS[levelIndex(entry.level)];
  const soft = level === 'debug' || level === 'info' ? 'transparent' : theme.levelsSoft[level];
  const lines = entry.msg.split('\n');
  return (
    <Pressable
      style={({ pressed }) => [styles.message, { borderColor: theme.levels[level], backgroundColor: pressed ? theme.surface3 : soft }]}
      onPress={() => onSelect(entry.seq)}
    >
      <View style={styles.about}>
        <Words size={10.5} bold style={{ color: theme.levels[level] }}>
          {tag}
        </Words>
        <Words size={11} tone="muted" lines={1} style={styles.shrinks}>
          {showNode ? entry.name : ''}
        </Words>
        <View style={styles.space} />
        {lines.length > 1 && (
          <Words size={10.5} tone="muted">
            +{lines.length - 1}
          </Words>
        )}
        {time !== 'none' && (
          <Words size={10.5} mono tone="muted">
            {time === 'clock' ? clockTime(entry.stamp) : stampTime(entry.stamp)}
          </Words>
        )}
      </View>
      <Words size={12.5} lines={1}>
        {lines[0]}
      </Words>
    </Pressable>
  );
});

const Node = memo(function Node({ info, chosen, onToggle }: { info: NodeInfo; chosen: boolean; onToggle: (name: string) => void }) {
  const theme = useTheme();
  const errors = info.counts[3] + info.counts[4];
  const warnings = info.counts[2];
  return (
    <Item
      icon={<Dot tone={info.node ? 'success' : 'muted'} />}
      label={info.name}
      help={`${info.node ? '' : 'Not running · '}${messages(info.total)}`}
      chosen={chosen}
      onPress={() => onToggle(info.name)}
    >
      {errors > 0 && (
        <Words bold size={12} style={{ color: theme.levels.error }}>
          {shortCount(errors)}
        </Words>
      )}
      {warnings > 0 && (
        <Words bold size={12} style={{ color: theme.levels.warn }}>
          {shortCount(warnings)}
        </Words>
      )}
    </Item>
  );
});

function Details({ entry, running }: { entry: LogEntry; running: ReadonlyMap<string, string> }) {
  const theme = useTheme();
  const { level, tag } = LEVELS[levelIndex(entry.level)];
  return (
    <>
      <Words bold style={{ color: theme.levels[level] }}>
        {tag}
      </Words>
      <Scroll style={[styles.text, { backgroundColor: theme.bg }]}>
        <Words mono size={12} selectable>
          {entry.msg}
        </Words>
      </Scroll>
      <Fact name="Time" value={`${clockTime(entry.stamp)} · ${stampTime(entry.stamp)}`} />
      {entry.file !== '' && <Fact name="Where" value={`${entry.file}:${entry.line}${entry.function ? ` · ${entry.function}` : ''}`} />}
      <Fact name="Node" value={runningNode(entry.name, running) ?? 'Not running'} />
    </>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  level: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 30, paddingHorizontal: 6, borderRadius: 7 },
  space: { flexGrow: 1 },
  filters: { flexDirection: 'row', gap: 6, width: '100%' },
  filter: { flex: 1 },
  shrinks: { flexShrink: 1 },
  empty: { padding: 24, textAlign: 'center' },
  message: { height: ROW, justifyContent: 'center', paddingHorizontal: 8, borderLeftWidth: 3 },
  about: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  newest: { position: 'absolute', right: 12, bottom: 12, borderWidth: 1, borderRadius: 20 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 26, paddingHorizontal: 10, borderTopWidth: 1 },
  nodes: { paddingHorizontal: 6, paddingBottom: 16 },
  text: { maxHeight: 320, padding: 10, borderRadius: 6 },
});

export const logsWidget = defineWidget<LogsConfig>({ ...logs, component: LogsWidget });
