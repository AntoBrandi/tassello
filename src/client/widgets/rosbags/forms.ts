// The Rosbags widget's forms, apart from their markup: a recording to start
// (ros2 bag record), a bag to play (ros2 bag play)

import { useMemo, useState } from 'react';

import type { GraphSnapshot } from '../../../shared/monitor.ts';
import type { BagCapabilities, BagInfo, Playback } from '../../../shared/rosbag.ts';
import { notify } from '../../notifications.tsx';
import { useConnection, useGraph } from '../../target.tsx';
import { errorMessage } from '../file_manager/folders.ts';
import { isHiddenName } from '../monitor/model.ts';
import { newBagPath, topicRate } from './model.ts';
import { FALLBACK_CAPABILITIES, loadRecordOptions, saveRecordOptions } from './options.ts';
import { ratesWith } from './playback.ts';

const TOPIC = /^\/?[A-Za-z_~{][\w/{}~]*$/;

// The topics to choose among: the graph's, and those chosen that it lacks
function topicRows(graph: GraphSnapshot | null, chosen: ReadonlySet<string>, hidden: boolean, filter: string) {
  const term = filter.trim().toLowerCase();
  const rows = (graph?.topics ?? [])
    .filter((topic) => hidden || !isHiddenName(topic.name) || chosen.has(topic.name))
    .map((topic) => ({ name: topic.name, type: topic.types.join(', '), publishers: topic.publishers as number | null }));
  for (const name of chosen) {
    if (!rows.some((row) => row.name === name)) {
      rows.push({ name, type: '', publishers: null });
    }
  }
  return rows
    .filter((row) => !term || row.name.toLowerCase().includes(term) || row.type.toLowerCase().includes(term))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, type, publishers }) => ({
      name,
      type,
      // Under its name
      note: publishers === null ? 'not in the graph now' : publishers === 0 ? `${type} · no publisher` : type,
    }));
}

// Those chosen among a list's
function useChosen(first: () => Iterable<string>) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(first()));
  const toggle = (name: string, on: boolean) =>
    setChosen((current) => {
      const next = new Set(current);
      if (on) {
        next.add(name);
      } else {
        next.delete(name);
      }
      return next;
    });
  return { chosen, setChosen, toggle };
}

// What it asks the robot, once at a time; onClose once it did
function useAsking(ask: () => Promise<string>, onClose: () => void) {
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      notify(await ask());
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setStarting(false);
    }
  };
  return { starting, error, setError, start };
}

export interface RecordFormProps {
  folder: string;
  // Chosen first
  topics: string[];
  capabilities: BagCapabilities | null;
  onClose: () => void;
}

export function useRecordForm({ folder, topics, capabilities, onClose }: RecordFormProps) {
  const connection = useConnection();
  const graph = useGraph();
  const [path, setPath] = useState(() => newBagPath(folder, 'rosbag2'));
  const [all, setAll] = useState(false);
  const { chosen, setChosen, toggle } = useChosen(() => topics);
  const [filter, setFilter] = useState('');
  const [typed, setTyped] = useState('');
  const [regex, setRegex] = useState('');
  const [exclude, setExclude] = useState('');
  const [options, setOptions] = useState(loadRecordOptions);
  const { starting, error, setError, start } = useAsking(async () => {
    const recording = await connection.bagsAction({
      action: 'record',
      path: path.trim(),
      topics: all ? [] : [...chosen],
      all,
      regex: all ? '' : regex.trim(),
      exclude: exclude.trim(),
      options,
    });
    saveRecordOptions(options);
    return `Recording into ${recording.path}`;
  }, onClose);

  const rows = useMemo(() => topicRows(graph, chosen, options.includeHidden, filter), [graph, chosen, options.includeHidden, filter]);
  const nothing = !all && chosen.size === 0 && !regex.trim();
  return {
    path,
    setPath,
    all,
    setAll,
    chosen,
    toggle,
    chooseShown: () => setChosen((current) => new Set([...current, ...rows.map((row) => row.name)])),
    chooseNone: () => setChosen(new Set()),
    filter,
    setFilter,
    rows,
    // Instead of the rows, if none
    noRows: graph ? 'No topic matches' : 'Reading the ROS graph…',
    // Another topic, which the graph may lack
    typed,
    setTyped,
    addTyped: () => {
      const name = typed.trim();
      if (!name) {
        return;
      }
      if (!TOPIC.test(name)) {
        setError(`Not a topic name: ${name}`);
        return;
      }
      toggle(name.startsWith('/') || name.startsWith('~') ? name : `/${name}`, true);
      setTyped('');
      setError(null);
    },
    regex,
    setRegex,
    exclude,
    setExclude,
    options,
    setOptions,
    known: capabilities ?? FALLBACK_CAPABILITIES,
    starting,
    error,
    ready: !starting && path.trim() !== '' && !nothing,
    start,
  };
}

export const PLAY_HINT =
  'Its messages published again on the robot’s topics (ros2 bag play), as they were recorded: the nodes receiving them cannot tell them from live ones.';

export interface PlayFormProps {
  bag: BagInfo;
  // The last playback, whose options are proposed again for the same bag
  last: Playback | null;
  onClose: () => void;
}

export function usePlayForm({ bag, last, onClose }: PlayFormProps) {
  const connection = useConnection();
  const again = last?.path === bag.path ? last : null;
  const [rate, setRate] = useState(again?.rate ?? 1);
  const [loop, setLoop] = useState(again?.loop ?? false);
  // ms from its start
  const [offset, setOffset] = useState(again?.startOffset ? again.startOffset * 1000 : 0);
  const [clock, setClock] = useState(again?.clock ?? false);
  const [paused, setPaused] = useState(again?.startPaused ?? false);
  const names = bag.topics.map((topic) => topic.name);
  const { chosen, setChosen, toggle } = useChosen(() => (again?.topics.length ? again.topics : names));
  const { starting, error, start } = useAsking(async () => {
    await connection.bagsAction({
      action: 'play',
      path: bag.path,
      rate,
      loop,
      topics: chosen.size === names.length ? [] : [...chosen],
      startOffset: offset / 1000,
      clock,
      startPaused: paused,
    });
    return `Playing ${bag.name}`;
  }, onClose);
  return {
    duration: bag.duration ?? 0,
    rate,
    rates: ratesWith(rate),
    setRate,
    loop,
    setLoop,
    offset,
    setOffset,
    clock,
    setClock,
    paused,
    setPaused,
    chosen,
    toggle,
    chooseAll: () => setChosen(new Set(names)),
    chooseNone: () => setChosen(new Set()),
    rows: bag.topics.map((topic) => ({
      name: topic.name,
      type: topic.type,
      note: [topic.type, topic.count !== null ? `${topic.count} messages` : '', topicRate(topic, bag.duration)].filter(Boolean).join(' · '),
    })),
    starting,
    error,
    ready: !starting && chosen.size > 0,
    start,
  };
}
