// The page's Diagnostics (src/client/widgets/diagnostics), drawn natively: a
// status's details are in a sheet

import { memo, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { DiagnosticChange, DiagnosticEntry } from '../../../src/shared/protocol.ts';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  HistoryIcon,
  ListIcon,
  MoreIcon,
  PauseIcon,
  TrashIcon,
  TreeIcon,
  UnfoldIcon,
} from '../../../src/client/icons.tsx';
import { useServerNow } from '../../../src/client/target.tsx';
import {
  copyStatus,
  diagnostics,
  latestChanges,
  useDiagnostics,
  type DiagnosticsConfig,
  type StatusRow,
} from '../../../src/client/widgets/diagnostics/diagnostics.ts';
import { LevelIcon } from '../../../src/client/widgets/diagnostics/LevelIcon.tsx';
import { clockTime, duration, levelInfo, levelOf, LEVELS, statusLevel, type Level } from '../../../src/client/widgets/diagnostics/model.ts';
import { shortCount } from '../../../src/client/widgets/logs/model.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Item, SearchField } from '../fields.tsx';
import { Fact, IconButton, List, Scroll, Toolbar, Words } from '../parts.tsx';
import { Sheet } from '../sheet.tsx';
import { drawn, Icon } from '../svg.tsx';
import { useTheme } from '../theme.ts';

const VIEWS = [
  { view: 'tree', icon: TreeIcon, label: 'As a tree' },
  { view: 'list', icon: ListIcon, label: 'As a list, the worst first' },
  { view: 'changes', icon: HistoryIcon, label: 'The latest changes' },
] as const;
const PROBLEMS = ['error', 'stale', 'warn'] as const;

function Mark({ level, size = 15 }: { level: Level; size?: number }) {
  const theme = useTheme();
  return drawn(<LevelIcon level={level} size={size} markColor={theme.surface} />, theme.levels[level], size);
}

function DiagnosticsWidget({ config }: WidgetProps<DiagnosticsConfig>) {
  const theme = useTheme();
  const shown = useDiagnostics(config);
  const { view, details, line } = shown;
  const [more, setMore] = useState(false);
  const act = (what: () => void) => () => {
    setMore(false);
    what();
  };
  return (
    <View style={styles.whole}>
      <Toolbar>
        {LEVELS.map(({ level, label }) => (
          <Pressable
            key={level}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${shown.counts[level]}`}
            accessibilityState={{ selected: shown.levels.has(level) }}
            style={[styles.level, { backgroundColor: theme.surface3, opacity: shown.levels.has(level) ? 1 : 0.4 }]}
            onPress={() => shown.toggleLevel(level, false)}
            // This level only
            onLongPress={() => shown.toggleLevel(level, true)}
          >
            <Mark level={level} size={13} />
            <Words size={12} bold>
              {shortCount(shown.counts[level])}
            </Words>
          </Pressable>
        ))}
        <View style={styles.space} />
        {VIEWS.map(({ view: each, icon, label }) => (
          <IconButton key={each} icon={icon} size={36} label={label} on={view === each} onPress={() => shown.setView(each)} />
        ))}
        <IconButton icon={MoreIcon} size={36} label="More" onPress={() => setMore(true)} />
        <SearchField
          value={shown.filterText}
          onChange={shown.setFilterText}
          placeholder={shown.regex ? 'Filter: a regular expression' : 'Filter…'}
          problem={!!shown.match.error}
          style={styles.search}
        />
      </Toolbar>
      {view === 'changes' ? (
        <List
          data={shown.shownChanges}
          keyExtractor={(change) => `${change.seq}`}
          ListEmptyComponent={<Empty text={shown.empty} />}
          renderItem={({ item }) => <Change change={item} name={shown.entries.get(item.status)?.name ?? ''} onSelect={shown.selectStatus} />}
        />
      ) : (
        <List
          data={shown.rows}
          keyExtractor={(row) => row.key}
          ListEmptyComponent={<Empty text={shown.empty} />}
          renderItem={({ item }) => <Row row={item} onSelect={shown.select} onFold={shown.fold} />}
        />
      )}
      <View style={[styles.line, { borderColor: theme.border }]}>
        {(line.tone === 'ok' || line.tone === 'warn' || line.tone === 'error' || line.tone === 'stale') && <Mark level={line.tone} size={12} />}
        <Words size={11.5} lines={1} tone={line.tone === 'failed' ? 'danger' : 'muted'} style={styles.shrinks}>
          {line.text}
        </Words>
      </View>
      <Sheet title="Diagnostics" open={more} onClose={() => setMore(false)}>
        {view === 'tree' && (
          <Item
            icon={<Icon of={UnfoldIcon} color={theme.textMuted} />}
            label={shown.unfolded ? 'Unfold only the groups with problems' : 'Unfold all the groups'}
            onPress={act(shown.toggleUnfolded)}
          />
        )}
        <Item
          icon={<Icon of={PauseIcon} color={theme.textMuted} />}
          label={shown.paused ? 'Resume' : 'Pause'}
          help="The statuses stay as they are"
          onPress={act(shown.togglePaused)}
        />
        <Item
          icon={<Words mono>.*</Words>}
          label="Filter by a regular expression"
          chosen={shown.regex}
          onPress={act(shown.toggleRegex)}
        />
        <Item
          icon={<Icon of={DownloadIcon} color={theme.textMuted} />}
          label={view === 'changes' ? 'Save the changes shown' : 'Save the statuses shown'}
          disabled={!shown.download}
          onPress={act(() => shown.download?.())}
        />
        <Item
          icon={<Icon of={TrashIcon} color={theme.textMuted} />}
          label={`Forget the statuses no longer published${shown.gone > 0 ? ` (${shown.gone})` : ''}`}
          disabled={shown.gone === 0}
          onPress={act(shown.forgetGone)}
        />
      </Sheet>
      <Sheet
        title={details?.label ?? ''}
        tools={details && <IconButton icon={CopyIcon} label="Copy" onPress={() => copyStatus(details.entry)} />}
        tall
        open={details !== null}
        onClose={() => shown.select(null)}
      >
        {details && <Details entry={details.entry} changes={shown.changes} />}
      </Sheet>
    </View>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <Words tone="muted" style={styles.empty}>
      {text}
    </Words>
  );
}

const Row = memo(function Row({ row, onSelect, onFold }: {
  row: StatusRow;
  onSelect: (key: string) => void;
  onFold: (key: string, open: boolean) => void;
}) {
  const theme = useTheme();
  const { key, depth, label, level, message, open, dim, status, problems } = row;
  const soft = level === 'warn' || level === 'error' ? theme.levelsSoft[level] : 'transparent';
  const fold = open === null ? undefined : () => onFold(key, open);
  return (
    <Pressable
      accessibilityLabel={`${label}, ${levelInfo(level).label}${message ? `, ${message}` : ''}`}
      accessibilityState={{ expanded: open ?? undefined }}
      style={({ pressed }) => [
        styles.row,
        { paddingLeft: 8 + depth * 16, borderColor: theme.border, backgroundColor: pressed ? theme.surface3 : soft, opacity: dim ? 0.55 : 1 },
      ]}
      onPress={status ? () => onSelect(key) : fold}
    >
      {fold ? (
        <Pressable accessible={false} hitSlop={{ top: 12, bottom: 12, left: 12, right: 6 }} onPress={fold}>
          <Icon of={open ? ChevronDownIcon : ChevronRightIcon} size={14} color={theme.textMuted} />
        </Pressable>
      ) : (
        depth > 0 && <View style={styles.fold} />
      )}
      <Mark level={level} />
      <View style={styles.text}>
        <Words lines={1}>{label}</Words>
        {message !== '' && (
          <Words size={12} tone="muted" lines={1}>
            {message}
          </Words>
        )}
      </View>
      {problems &&
        PROBLEMS.filter((each) => problems[each] > 0).map((each) => (
          <Words key={each} size={11.5} bold style={{ color: theme.levels[each] }}>
            {shortCount(problems[each])}
          </Words>
        ))}
    </Pressable>
  );
});

const Change = memo(function Change({ change, name, onSelect }: { change: DiagnosticChange; name: string; onSelect: (status: number) => void }) {
  const theme = useTheme();
  return (
    <Pressable
      style={({ pressed }) => [styles.row, { borderColor: theme.border, backgroundColor: pressed ? theme.surface3 : 'transparent' }]}
      onPress={() => onSelect(change.status)}
    >
      <Words size={11.5} mono tone="muted">
        {clockTime(change.time)}
      </Words>
      <Mark level={levelOf(change.level)} />
      <View style={styles.text}>
        <Words lines={1}>{name}</Words>
        {change.message !== '' && (
          <Words size={12} tone="muted" lines={1}>
            {change.message}
          </Words>
        )}
      </View>
    </Pressable>
  );
});

function Details({ entry, changes }: { entry: DiagnosticEntry; changes: DiagnosticChange[] }) {
  const theme = useTheme();
  const now = useServerNow(1000);
  const level = statusLevel(entry);
  const published = levelOf(entry.level);
  const recent = useMemo(() => latestChanges(changes, entry), [changes, entry]);
  return (
    <Scroll contentContainerStyle={styles.details}>
      <View style={styles.level}>
        <Mark level={level} size={16} />
        <Words bold style={{ color: theme.levels[level] }}>
          {levelInfo(level).tag}
        </Words>
      </View>
      {entry.message !== '' && (
        <Words mono selectable style={[styles.message, { backgroundColor: theme.bg }]}>
          {entry.message}
        </Words>
      )}
      <Fact name="Name" value={entry.name} />
      <Fact name="Since" value={`${clockTime(entry.since)} · ${duration(now - entry.since)}`} />
      {entry.stale && (
        <Fact
          name="Last received"
          value={`${clockTime(entry.updated)} · ${duration(now - entry.updated)} ago${published !== 'stale' ? `, at ${levelInfo(published).tag}` : ''}`}
        />
      )}
      {entry.hardwareId !== '' && <Fact name="Hardware ID" value={entry.hardwareId} />}
      <Words bold style={styles.heading}>
        Values
      </Words>
      {entry.values.length > 0 ? (
        entry.values.map(({ key, value }, i) => <Fact key={i} name={key} value={value} mono />)
      ) : (
        <Words tone="muted">None</Words>
      )}
      <Words bold style={styles.heading}>
        Latest changes
      </Words>
      {recent.map((change) => (
        <View key={change.seq} style={styles.change}>
          <Words size={11.5} mono tone="muted">
            {clockTime(change.time)}
          </Words>
          <Mark level={levelOf(change.level)} />
          <Words style={styles.shrinks}>{change.message}</Words>
        </View>
      ))}
      {recent.length === 0 && <Words tone="muted">None seen</Words>}
    </Scroll>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  level: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingHorizontal: 7, borderRadius: 7 },
  space: { flexGrow: 1 },
  search: { width: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 42, paddingHorizontal: 10, paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  fold: { width: 14 },
  text: { flex: 1 },
  empty: { padding: 24, textAlign: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 26, paddingHorizontal: 10, borderTopWidth: 1 },
  shrinks: { flexShrink: 1 },
  details: { gap: 6, paddingHorizontal: 16, paddingBottom: 24 },
  message: { padding: 10, borderRadius: 6 },
  heading: { marginTop: 10 },
  change: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});

export const diagnosticsWidget = defineWidget<DiagnosticsConfig>({ ...diagnostics, component: DiagnosticsWidget });
