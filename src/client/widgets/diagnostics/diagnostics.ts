// The diagnostics widget but for its drawing: its properties, and what it shows
// of the robot's, as its toolbar has it

import { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useState } from 'react';

import type { DiagnosticChange, DiagnosticEntry, StreamStatus } from '../../../shared/protocol.ts';
import { copyText } from '../../clipboard.ts';
import { downloadText, exportFileName } from '../../download.ts';
import { DiagnosticsIcon } from '../../icons.tsx';
import { notify } from '../../notifications.tsx';
import { useConnection } from '../../target.tsx';
import { textMatch } from '../logs/model.ts';
import type { WidgetBase } from '../types.ts';
import {
  AUTO_FOLDING,
  changeLine,
  displayed,
  EMPTY,
  filterChanges,
  isForgotten,
  keepUnfolded,
  levelsFrom,
  reduce,
  rowMessage,
  statusScope,
  statusText,
  viewDiagnostics,
  type Filter,
  type Folding,
  type Level,
} from './model.ts';

export type View = 'tree' | 'list' | 'changes';

export interface DiagnosticsConfig {
  topic: string;
  statuses: string;
  level: Level;
  filter: string;
  regex: boolean;
  view: View;
}

// Of the tree, or the list: a status, or a group
export interface StatusRow {
  key: string;
  depth: number;
  label: string;
  // The worst of its own and of those under it
  level: Level;
  message: string;
  // Its children unfolded or folded; null: none
  open: boolean | null;
  // Shown for those under it, not itself matching the filters
  dim: boolean;
  // It has a status of its own, which it shows the details of; else it folds
  // and unfolds when clicked
  status: boolean;
  // Folded away under it
  problems: { error: number; stale: number; warn: number } | null;
}

// Of a status's, in its details
const STATUS_CHANGES = 10;

// Of the status line, the worst first
const PROBLEMS: { level: Level; one: string; many: string }[] = [
  { level: 'error', one: 'error', many: 'errors' },
  { level: 'stale', one: 'stale', many: 'stale' },
  { level: 'warn', one: 'warning', many: 'warnings' },
];

export function statuses(count: number): string {
  return `${count.toLocaleString()} status${count === 1 ? '' : 'es'}`;
}

// A status's latest changes of level, the latest first
export function latestChanges(changes: DiagnosticChange[], entry: DiagnosticEntry): DiagnosticChange[] {
  return changes
    .filter((change) => change.status === entry.id)
    .slice(-STATUS_CHANGES)
    .reverse();
}

export function copyStatus(entry: DiagnosticEntry): void {
  copyText(statusText(entry)).then(
    () => notify('Copied the status'),
    (e: unknown) => notify(`Could not copy the status: ${e instanceof Error ? e.message : e}`, 'error'),
  );
}

export function useDiagnostics(config: DiagnosticsConfig) {
  const connection = useConnection();
  const [model, dispatch] = useReducer(reduce, EMPTY);
  const [status, setStatus] = useState<{ state: StreamStatus['state']; message: string }>({
    state: 'waiting',
    message: 'Connecting…',
  });
  // The toolbar's, from the config's
  const [levels, setLevels] = useState<ReadonlySet<Level>>(() => levelsFrom(config.level));
  const [filterText, setFilterText] = useState(config.filter);
  const [regex, setRegex] = useState(config.regex);
  const [view, setView] = useState<View>(config.view);
  const [folding, setFolding] = useState<Folding>(AUTO_FOLDING);
  // A node of the tree, by key
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => setLevels(levelsFrom(config.level)), [config.level]);
  useEffect(() => setFilterText(config.filter), [config.filter]);
  useEffect(() => setRegex(config.regex), [config.regex]);
  useEffect(() => setView(config.view), [config.view]);

  const topic = config.topic.trim();
  useEffect(() => {
    dispatch({ type: 'reset' });
    if (!topic) {
      setStatus({ state: 'error', message: 'No diagnostics topic: set one in edit mode' });
      return;
    }
    setStatus({ state: 'waiting', message: 'Connecting…' });
    return connection.subscribeDiagnostics(
      { topic },
      {
        status: (state, message) => setStatus({ state, message }),
        update: (update) => dispatch({ type: 'update', update }),
      },
    );
  }, [connection, topic]);

  // Other diagnostics: nothing selected, folded as they come
  useEffect(() => {
    setSelected(null);
    setFolding(AUTO_FOLDING);
  }, [model.version]);

  // Typed, the tree follows when it can
  const text = useDeferredValue(filterText);
  const scope = useMemo(() => statusScope(config.statuses), [config.statuses]);
  const match = useMemo(() => textMatch(text, regex), [text, regex]);
  const filter = useMemo<Filter>(() => ({ scope, levels, text: match.test }), [scope, levels, match]);
  const { statuses: entries, changes } = displayed(model);
  const kept = useMemo(
    () => [...entries.values()].filter((entry) => !isForgotten(model.forgotten, entry)),
    [entries, model.forgotten],
  );
  const shown = useMemo(() => viewDiagnostics(kept, filter, folding), [kept, filter, folding]);
  useEffect(() => setFolding((current) => keepUnfolded(shown, current)), [shown]);
  const shownChanges = useMemo(
    () => (view === 'changes' ? filterChanges(changes, entries, filter) : []),
    [view, changes, entries, filter],
  );

  const rows = useMemo<StatusRow[]>(
    () =>
      view === 'list'
        ? shown.list.map((node) => ({
            key: node.key,
            depth: 0,
            label: node.entry!.name,
            level: node.own!,
            message: node.entry!.message,
            open: null,
            dim: false,
            status: true,
            problems: null,
          }))
        : shown.rows.map(({ node, depth, open, dim, counts }) => ({
            key: node.key,
            depth,
            label: node.label,
            level: node.worst,
            message: rowMessage(node),
            open,
            dim,
            status: node.entry !== null,
            problems: open === false ? counts : null,
          })),
    [view, shown],
  );

  const fold = useCallback(
    (key: string, open: boolean) =>
      setFolding((current) => ({ ...current, chosen: new Map(current.chosen).set(key, !open) })),
    [],
  );

  const toggleLevel = (level: Level, only: boolean) =>
    setLevels((current) => {
      if (only) {
        return new Set([level]);
      }
      const next = new Set(current);
      if (!next.delete(level)) {
        next.add(level);
      }
      return next;
    });

  const node = selected === null ? undefined : shown.nodes.get(selected);
  const details = node?.entry ? { entry: node.entry, label: node.label } : null;
  const gone = [...shown.nodes.values()].flatMap((n) => (n.entry?.stale ? [n.entry.id] : []));

  let empty = view === 'changes' ? 'No change matches the filters' : 'No status matches the filters';
  if (!model.received) {
    empty = status.state === 'error' ? status.message : 'Reading the diagnostics…';
  } else if (shown.nodes.size === 0) {
    if (kept.length < entries.size) {
      empty = 'The statuses no longer published are forgotten: they show again once published';
    } else {
      empty = scope ? `No status of ${config.statuses.trim()} yet` : 'No status yet';
    }
  } else if (view === 'changes' && changes.length === 0) {
    empty = 'No change of level yet';
  }

  let line: { text: string; tone: Level | 'failed' | 'idle' | 'paused' };
  if (status.state === 'error') {
    line = { text: status.message, tone: 'failed' };
  } else if (!model.received) {
    line = { text: status.message, tone: 'idle' };
  } else {
    const parts: string[] = [];
    if (status.state === 'waiting') {
      parts.push(status.message);
    }
    if (shown.total > 0) {
      const problems = PROBLEMS.filter(({ level }) => shown.totals[level] > 0).map(
        ({ level, one, many }) => `${shown.totals[level].toLocaleString()} ${shown.totals[level] === 1 ? one : many}`,
      );
      parts.push(problems.length > 0 ? problems.join(', ') : 'All OK');
      parts.push(
        shown.filtering && view !== 'changes'
          ? `${shown.matching.toLocaleString()} of ${statuses(shown.total)} shown`
          : statuses(shown.total),
      );
    }
    if (model.frozen) {
      parts.push('paused');
    }
    line = { text: parts.join(' · ') || 'No status yet', tone: model.frozen ? 'paused' : (shown.worst ?? 'idle') };
  }

  const downloadShown = () => {
    if (view === 'changes') {
      const lines = shownChanges.map((change) => changeLine(change, entries.get(change.status))).reverse();
      downloadText(exportFileName('diagnostics_changes', connection.hostname, 'txt'), lines.join('\n') + '\n');
    } else {
      downloadText(exportFileName('diagnostics', connection.hostname, 'txt'), shown.list.map((n) => statusText(n.entry!)).join('\n\n') + '\n');
    }
  };

  return {
    // The toolbar
    levels,
    toggleLevel,
    counts: shown.counts,
    filterText,
    setFilterText,
    match,
    regex,
    toggleRegex: () => setRegex((on) => !on),
    view,
    setView,
    unfolded: folding.mode === 'all',
    toggleUnfolded: () => setFolding({ mode: folding.mode === 'all' ? 'auto' : 'all', chosen: new Map() }),
    paused: model.frozen !== null,
    togglePaused: () => dispatch({ type: model.frozen ? 'resume' : 'pause' }),
    // null: nothing to download
    download: (view === 'changes' ? shownChanges.length : shown.list.length) > 0 ? downloadShown : null,
    gone: gone.length,
    forgetGone: () => dispatch({ type: 'forget', ids: gone }),
    // What it shows
    rows,
    fold,
    shownChanges,
    changes,
    entries,
    empty,
    selected,
    select: setSelected,
    selectStatus: (id: number) => setSelected(shown.keys.get(id) ?? null),
    details,
    line,
  };
}

export const diagnostics: WidgetBase<DiagnosticsConfig> = {
  type: 'diagnostics',
  name: 'Diagnostics',
  description: 'The robot’s diagnostics (/diagnostics, /diagnostics_agg): each status’s level, message and values, filtered by level and text.',
  icon: DiagnosticsIcon,
  defaultSize: { w: 8, h: 6 },
  minSize: { w: 3, h: 3 },
  roomy: true,
  properties: [
    {
      key: 'topic',
      label: 'Diagnostics topic',
      kind: 'topic',
      default: '/diagnostics',
      topicTypes: ['diagnostic_msgs/msg/DiagnosticArray'],
      help: 'diagnostic_msgs/DiagnosticArray: /diagnostics has every node’s statuses, /diagnostics_agg the aggregator’s tree of them',
    },
    {
      key: 'statuses',
      label: 'Statuses',
      kind: 'string',
      default: '',
      placeholder: 'Sensors, motor_*',
      help: 'Only these, with those under them: names, paths or globs (*), separated by commas. From the root if they start with /, else at any depth. All if empty',
    },
    {
      key: 'level',
      label: 'Levels shown',
      kind: 'select',
      default: 'ok',
      options: [
        { value: 'ok', label: 'All' },
        { value: 'warn', label: 'Problems: warnings, errors, stale' },
        { value: 'stale', label: 'Errors and stale' },
        { value: 'error', label: 'Errors only' },
      ],
      help: 'When the panel opens: its toolbar shows and hides each level',
    },
    {
      key: 'filter',
      label: 'Filter',
      kind: 'string',
      default: '',
      placeholder: 'lidar; battery',
      help: 'Only the statuses whose name, message or hardware ID contain any of these, separated by ;. The toolbar changes it',
    },
    {
      key: 'regex',
      label: 'Filter as a regular expression',
      kind: 'boolean',
      default: false,
    },
    {
      key: 'view',
      label: 'View',
      kind: 'select',
      default: 'tree',
      options: [
        { value: 'tree', label: 'Tree' },
        { value: 'list', label: 'List, the worst first' },
        { value: 'changes', label: 'Latest changes of level' },
      ],
      help: 'When the panel opens: its toolbar changes it',
    },
  ],
};
