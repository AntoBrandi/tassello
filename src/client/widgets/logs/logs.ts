// The logs widget but for its drawing: its properties, and the messages it
// shows of the robot's, as its toolbar has it

import { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useState } from 'react';

import type { LogEntry, StreamStatus } from '../../../shared/protocol.ts';
import { copyText } from '../../clipboard.ts';
import { downloadText, exportFileName } from '../../download.ts';
import { LogsIcon } from '../../icons.tsx';
import { notify } from '../../notifications.tsx';
import { useConnection } from '../../target.tsx';
import type { WidgetBase } from '../types.ts';
import {
  EMPTY,
  filterLog,
  indexOfSeq,
  levelsFrom,
  logLine,
  nodeScope,
  reduce,
  textMatch,
  type Level,
  type TimeFormat,
} from './model.ts';

export interface LogsConfig {
  topic: string;
  nodes: string;
  level: Level;
  include: string;
  exclude: string;
  regex: boolean;
  time: TimeFormat;
}

export function messages(count: number): string {
  return `${count.toLocaleString()} message${count === 1 ? '' : 's'}`;
}

export function copyMessage(entry: LogEntry): void {
  copyText(logLine(entry)).then(
    () => notify('Copied the message'),
    (e: unknown) => notify(`Could not copy the message: ${e instanceof Error ? e.message : e}`, 'error'),
  );
}

export function useLogs(config: LogsConfig) {
  const connection = useConnection();
  const [model, dispatch] = useReducer(reduce, EMPTY);
  const [status, setStatus] = useState<{ state: StreamStatus['state']; message: string }>({
    state: 'waiting',
    message: 'Connecting…',
  });
  // The toolbar's, from the config's
  const [levels, setLevels] = useState<ReadonlySet<Level>>(() => levelsFrom(config.level));
  const [include, setInclude] = useState(config.include);
  const [exclude, setExclude] = useState(config.exclude);
  const [regex, setRegex] = useState(config.regex);
  // Chosen in the list of nodes
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [follow, setFollow] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => setLevels(levelsFrom(config.level)), [config.level]);
  useEffect(() => setInclude(config.include), [config.include]);
  useEffect(() => setExclude(config.exclude), [config.exclude]);
  useEffect(() => setRegex(config.regex), [config.regex]);

  const topic = config.topic.trim();
  useEffect(() => {
    dispatch({ type: 'reset' });
    if (!topic) {
      setStatus({ state: 'error', message: 'No log topic: set one in edit mode' });
      return;
    }
    setStatus({ state: 'waiting', message: 'Connecting…' });
    return connection.subscribeRosout(
      { topic },
      {
        status: (state, message) => setStatus({ state, message }),
        update: (update) => dispatch({ type: 'update', update }),
      },
    );
  }, [connection, topic]);

  // Another log: from its newest
  useEffect(() => {
    setSelected(null);
    setFollow(true);
  }, [model.version]);

  // Typed, the list follows when it can
  const includeText = useDeferredValue(include);
  const excludeText = useDeferredValue(exclude);
  const scope = useMemo(() => nodeScope(config.nodes), [config.nodes]);
  const includeMatch = useMemo(() => textMatch(includeText, regex), [includeText, regex]);
  const excludeMatch = useMemo(() => textMatch(excludeText, regex), [excludeText, regex]);
  const view = useMemo(
    () =>
      filterLog(model.entries, model.running, {
        scope,
        nodes: chosen,
        levels,
        include: includeMatch.test,
        exclude: excludeMatch.test,
      }),
    [model.entries, model.running, scope, chosen, levels, includeMatch, excludeMatch],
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

  const toggleNode = useCallback(
    (name: string) =>
      setChosen((current) => {
        const next = new Set(current);
        if (!next.delete(name)) {
          next.add(name);
        }
        return next;
      }),
    [],
  );

  const found = selected === null ? undefined : model.entries[indexOfSeq(model.entries, selected)];
  const details = found?.seq === selected ? found : undefined;
  const logged = view.nodes.filter((info) => info.total > 0);

  let empty = 'No message matches the filters';
  if (!model.received) {
    empty = status.state === 'error' ? status.message : 'Reading the log…';
  } else if (model.entries.length === 0) {
    empty = model.cleared ? 'Cleared: the new messages will show here' : 'No message yet';
  } else if (view.total === 0) {
    empty = `No message of ${config.nodes.trim()} yet`;
  }

  let line: { text: string; tone: 'error' | 'idle' | 'paused' | StreamStatus['state'] };
  if (status.state === 'error') {
    line = { text: status.message, tone: 'error' };
  } else if (!model.received) {
    line = { text: status.message, tone: 'idle' };
  } else {
    const parts = [
      view.shown.length === view.total ? messages(view.total) : `${view.shown.length.toLocaleString()} of ${messages(view.total)}`,
    ];
    if (chosen.size > 0) {
      parts.push(chosen.size === 1 ? `of ${[...chosen][0]}` : `of ${chosen.size} nodes`);
    }
    if (model.skipped > 0) {
      parts.push(`${model.skipped.toLocaleString()} skipped: too many at once`);
    }
    if (model.paused) {
      parts.push(model.pending.length > 0 ? `paused, ${messages(model.pending.length)} waiting` : 'paused');
    }
    line = { text: parts.join(' · '), tone: model.paused ? 'paused' : status.state };
  }

  return {
    // The toolbar
    levels,
    toggleLevel,
    include,
    setInclude,
    includeMatch,
    exclude,
    setExclude,
    excludeMatch,
    regex,
    toggleRegex: () => setRegex((on) => !on),
    paused: model.paused,
    togglePaused: () => dispatch({ type: model.paused ? 'resume' : 'pause' }),
    follow,
    setFollow,
    download: () => downloadText(exportFileName('rosout', connection.hostname, 'log'), view.shown.map(logLine).join('\n') + '\n'),
    // null: nothing to clear
    clear:
      model.entries.length === 0 && model.pending.length === 0
        ? null
        : () => {
            setSelected(null);
            dispatch({ type: 'clear' });
          },
    // The nodes: those chosen, none for all
    chosen,
    setChosen,
    toggleNode,
    running: model.running,
    // Those that logged
    logged,
    // The messages
    view,
    version: model.version,
    showNode: chosen.size !== 1 && logged.length !== 1,
    empty,
    selected,
    select: setSelected,
    details,
    line,
  };
}

export const logs: WidgetBase<LogsConfig> = {
  type: 'logs',
  name: 'Logs',
  description: 'The ROS log of every node (/rosout), coloured by level, filtered by node, level and text.',
  icon: LogsIcon,
  defaultSize: { w: 10, h: 6 },
  minSize: { w: 4, h: 3 },
  roomy: true,
  properties: [
    {
      key: 'topic',
      label: 'Log topic',
      kind: 'topic',
      default: '/rosout',
      topicTypes: ['rcl_interfaces/msg/Log'],
      help: 'rcl_interfaces/Log: every node’s logger publishes on /rosout',
    },
    {
      key: 'nodes',
      label: 'Nodes',
      kind: 'string',
      default: '',
      placeholder: 'amcl, *_server',
      help: 'Only these nodes, with their child loggers: names or globs (*), separated by commas or spaces. All if empty',
    },
    {
      key: 'level',
      label: 'Levels shown',
      kind: 'select',
      default: 'debug',
      options: [
        { value: 'debug', label: 'All' },
        { value: 'info', label: 'Info and above' },
        { value: 'warn', label: 'Warnings and above' },
        { value: 'error', label: 'Errors and above' },
      ],
      help: 'When the panel opens: its toolbar shows and hides each level',
    },
    {
      key: 'include',
      label: 'Include',
      kind: 'string',
      default: '',
      placeholder: 'goal; path',
      help: 'Only the messages containing any of these, separated by ;. The toolbar changes it',
    },
    {
      key: 'exclude',
      label: 'Exclude',
      kind: 'string',
      default: '',
      placeholder: 'Publishing',
      help: 'Not the messages containing any of these, separated by ;. The toolbar changes it',
    },
    {
      key: 'regex',
      label: 'Filters as regular expressions',
      kind: 'boolean',
      default: false,
    },
    {
      key: 'time',
      label: 'Time',
      kind: 'select',
      default: 'clock',
      options: [
        { value: 'clock', label: 'Clock time, 14:03:27.512' },
        { value: 'stamp', label: 'ROS stamp, in seconds' },
        { value: 'none', label: 'Hidden' },
      ],
      help: 'Of the messages’ stamps, on their nodes’ clocks: seconds on sim time',
    },
  ],
};
