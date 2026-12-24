// The ROS graph, as the ros2 command line shows it, on sheets: its topics,
// services and actions, filtered by name or type, the hidden ones on demand.
// A topic's messages, rate, bandwidth and delay, endpoints and QoS, a message
// to publish (ros2 topic echo, hz, bw, delay, info, pub); a service to call
// (ros2 service call, info, echo); an action's goals, whoever sent them, and
// a goal to send (ros2 action send_goal, info); their types' definitions
// (ros2 interface show).
//
// The server polls the graph (see src/server/ros_graph.ts) and follows what
// the pages ask (topic_monitor.ts, actions.ts); what a widget publishes goes
// on while it shows other topics, until stopped.

import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { ActionIcon, MonitorIcon, ServiceIcon, TopicIcon } from '../../icons.tsx';
import { useConnection, useGraph } from '../../target.tsx';
import { shortCount, textMatch } from '../logs/model.ts';
import type { WidgetBase } from '../types.ts';
import { filterEntries, sheetEntries, shortType, type Entry, type Sheet } from './model.ts';
import { Publishings } from './publishing.ts';

export interface MonitorConfig {
  sheet: Sheet;
  name: string;
  filter: string;
  regex: boolean;
  hidden: boolean;
  window: number;
  truncate: number;
}

export const SHEETS: { sheet: Sheet; label: string; title: string; Icon: typeof TopicIcon; out: string; in: string }[] = [
  { sheet: 'topics', label: 'Topics', title: 'The topics (ros2 topic list)', Icon: TopicIcon, out: 'publishers', in: 'subscribers' },
  { sheet: 'services', label: 'Services', title: 'The services (ros2 service list)', Icon: ServiceIcon, out: 'servers', in: 'clients' },
  { sheet: 'actions', label: 'Actions', title: 'The actions (ros2 action list)', Icon: ActionIcon, out: 'servers', in: 'clients' },
];

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}

export function useMonitor(config: MonitorConfig) {
  const connection = useConnection();
  const graph = useGraph();
  const [sheet, setSheet] = useState<Sheet>(config.sheet);
  const [filterText, setFilterText] = useState(config.filter);
  const [regex, setRegex] = useState(config.regex);
  const [hidden, setHidden] = useState(config.hidden);
  // The entry shown, as last seen in the graph
  const [selected, setSelected] = useState<{ sheet: Sheet; entry: Entry } | null>(null);
  // What it publishes, live: state, not a cache (useMemo's may be dropped).
  // The connection is the same while it is mounted (TargetProvider).
  const [publishings] = useState(() => new Publishings(connection));
  const publishing = useSyncExternalStore(publishings.subscribe, publishings.list);

  useEffect(() => setSheet(config.sheet), [config.sheet]);
  useEffect(() => setFilterText(config.filter), [config.filter]);
  useEffect(() => setRegex(config.regex), [config.regex]);
  useEffect(() => setHidden(config.hidden), [config.hidden]);
  useEffect(() => () => publishings.stopAll(), [publishings]);


  // The configured one, once in the graph
  const opened = useRef(false);
  useEffect(() => {
    const name = config.name.trim();
    if (!graph || opened.current || !name) {
      return;
    }
    const entry = sheetEntries(graph, config.sheet).find((e) => e.name === name || e.name === `/${name}`);
    if (entry) {
      opened.current = true;
      setSelected({ sheet: config.sheet, entry });
    }
  }, [graph, config.name, config.sheet]);

  const text = useDeferredValue(filterText);
  const match = useMemo(() => textMatch(text, regex), [text, regex]);
  const all = useMemo(
    () => Object.fromEntries(SHEETS.map(({ sheet: s }) => [s, sheetEntries(graph, s)])) as Record<Sheet, Entry[]>,
    [graph],
  );
  const shown = useMemo(() => filterEntries(all[sheet], hidden, match.test), [all, sheet, hidden, match]);
  const hiddenCount = all[sheet].filter((e) => e.hidden).length;

  // The entry shown, as the graph has it now
  const current = selected && (all[selected.sheet].find((e) => e.name === selected.entry.name) ?? null);
  const details = selected ? { sheet: selected.sheet, entry: current ?? selected.entry, gone: graph !== null && !current } : null;

  const select = (entry: Entry) =>
    setSelected((now) => (now?.sheet === sheet && now.entry.name === entry.name ? null : { sheet, entry }));


  const sheetInfo = SHEETS.find((s) => s.sheet === sheet)!;

  // Instead of the list
  let missing: string | null = null;
  if (!graph) {
    missing = 'Reading the ROS graph…';
  } else if (shown.length === 0) {
    missing =
      all[sheet].length === 0
        ? `No ${sheet} in the ROS graph`
        : match.test
          ? `No ${sheet.replace(/s$/, '')} matches the filter${!hidden && hiddenCount ? ', among those not hidden' : ''}`
          : `Only hidden ${sheet}: show them with the eye`;
  }

  let line: { text: string; tone: string };
  if (!graph) {
    line = { text: 'Reading the ROS graph…', tone: 'idle' };
  } else {
    const one = sheet.replace(/s$/, '');
    const listed = hidden ? all[sheet].length : all[sheet].length - hiddenCount;
    const parts = [
      shown.length < listed ? `${shown.length.toLocaleString()} of ${plural(listed, one)} shown` : plural(listed, one),
    ];
    if (!hidden && hiddenCount > 0) {
      parts.push(`${hiddenCount.toLocaleString()} hidden`);
    }
    parts.push(plural(graph.nodes.length, 'node'));
    if (details?.gone) {
      parts.unshift(`${details.entry.name} is gone from the graph`);
    }
    line = { text: parts.join(' · '), tone: details?.gone ? 'warn' : 'idle' };
  }

  return {
    graph,
    sheet,
    setSheet,
    sheetInfo,
    // Of each sheet
    count: (s: Sheet) => shortCount(filterEntries(all[s], hidden, null).length),
    filterText,
    setFilterText,
    // Why the filter is not one, null: it is
    filterError: match.error,
    regex,
    setRegex,
    hidden,
    setHidden,
    hiddenCount,
    shown,
    missing,
    details,
    select,
    open: (entry: Entry) => setSelected({ sheet, entry }),
    close: () => setSelected(null),
    line,
    publishings,
    // What it publishes now
    running: publishing.filter((p) => !p.state.done),
  };
}

// How a row puts it
export function entryTexts(entry: Entry, sheet: (typeof SHEETS)[number]) {
  const several = entry.types.length > 1;
  return {
    several,
    type: several ? `${entry.types.length} types` : shortType(entry.types[0] ?? ''),
    counts: `${plural(entry.out, sheet.out.replace(/s$/, ''))}, ${plural(entry.in, sheet.in.replace(/s$/, ''))}`,
  };
}

export const monitor: WidgetBase<MonitorConfig> = {
  type: 'monitor',
  name: 'ROS Monitor',
  description:
    'The ROS graph, as the ros2 command line shows it: topics to echo, measure and publish on, services to call, actions’ goals to follow and send.',
  icon: MonitorIcon,
  defaultSize: { w: 10, h: 8 },
  minSize: { w: 3, h: 4 },
  roomy: true,
  properties: [
    {
      key: 'sheet',
      label: 'Sheet',
      kind: 'select',
      default: 'topics',
      options: [
        { value: 'topics', label: 'Topics' },
        { value: 'services', label: 'Services' },
        { value: 'actions', label: 'Actions' },
      ],
      help: 'When the panel opens: its toolbar changes it',
    },
    {
      key: 'name',
      label: 'Opened',
      kind: 'string',
      default: '',
      placeholder: '/odom',
      help: 'A topic, service or action of the sheet to open with the panel, e.g. a widget showing /odom’s messages',
    },
    {
      key: 'filter',
      label: 'Filter',
      kind: 'string',
      default: '',
      placeholder: 'scan; nav2_msgs',
      help: 'Only those whose name or type contain any of these, separated by ;. The toolbar changes it',
    },
    { key: 'regex', label: 'Filter as a regular expression', kind: 'boolean', default: false },
    {
      key: 'hidden',
      label: 'Show the hidden ones',
      kind: 'boolean',
      default: false,
      help: 'Names with a part starting with _ (an action’s topics and services), and every node’s parameter services',
    },
    {
      key: 'window',
      label: 'Rate window (messages)',
      kind: 'number',
      default: 100,
      min: 2,
      max: 10_000,
      step: 1,
      help: 'The latest messages a topic’s rate, bandwidth and delay are of (ros2 topic hz --window)',
    },
    {
      key: 'truncate',
      label: 'Echoed lists cut after',
      kind: 'number',
      default: 128,
      min: 1,
      max: 10_000,
      step: 1,
      help: 'Lists and strings longer than this are cut (ros2 topic echo --truncate-length)',
    },
  ],
};
