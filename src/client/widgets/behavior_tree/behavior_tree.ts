// The behavior tree inspector, but for its drawing: what a BT.CPP behavior
// tree is doing, from its log (nav2_msgs/msg/BehaviorTreeLog, Nav2's
// /behavior_tree_log), on the tree of its XML file: the running branch, each
// node's status and last result, its counts and ports, and the latest
// transitions. As a graph or a list.
//
// The server follows the log and keeps the nodes' state (see
// src/server/behavior_trees.ts): it sends the tree, then what changes, at most
// 10 times a second. It also records the log into rosbags, on the robot (ros2
// bag record, as the Rosbags widget records), and plays them back: the widget
// shows them as it shows the log.

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import type { BehaviorTreePlaybackState, BehaviorTreeRecording, StreamStatus } from '../../../shared/protocol.ts';
import type { RecordOptions } from '../../../shared/rosbag.ts';
import type { BehaviorTreeHandlers, BehaviorTreePlaybackRequest } from '../../connection.ts';
import { TreeIcon } from '../../icons.tsx';
import { notify } from '../../notifications.tsx';
import { useConnection, useServerNow } from '../../target.tsx';
import { baseName, newBagPath } from '../rosbags/model.ts';
import { loadRecordOptions, saveRecordOptions } from '../rosbags/options.ts';
import type { WidgetBase } from '../types.ts';
import type { Direction } from './layout.ts';
import { EMPTY, reduce, treeBanners, treeSummary, type Model, type TreeBanner, type TreeLine } from './model.ts';

export type TreeView = 'graph' | 'list';

export interface BehaviorTreeConfig {
  topic: string;
  tree: string;
  view: 'auto' | TreeView;
  direction: Direction;
  showPorts: boolean;
  recordFolder: string;
}

// Narrower than this, the automatic view is the list
const NARROW_PX = 420;

// As the page last heard it, and when
type Playback = BehaviorTreePlaybackState & { at: number };

// Where the playback is now: where it was, and since then at its speed
function playbackTime(playback: Playback): number {
  return playback.playing ? Math.min(playback.end, playback.time + (Date.now() - playback.at) * playback.speed) : playback.time;
}

// What the controls of a bag played back take (PlaybackControls)
export interface TreePlayback {
  playing: boolean;
  // ms from the bag's start
  position: number;
  duration: number;
  rate: number;
  disabled: boolean;
  error: string | null;
  onPlay: (playing: boolean) => void;
  onSeek: (position: number) => void;
  onRate: (rate: number) => void;
}

export interface ShownTree {
  topic: string;
  model: Model;
  // Instead of the nodes, while there are none
  message: string | null;
  view: TreeView;
  // It has a file: as a graph too
  hasTree: boolean;
  setView: (view: TreeView) => void;
  follow: boolean;
  setFollow: (follow: boolean) => void;
  // The node whose details are shown
  selected: number | null;
  select: (node: number | null) => void;
  // From the log or the details: the graph shows it too
  show: (node: number) => void;
  folded: ReadonlySet<number>;
  fold: (node: number) => void;
  focus: { node: number; seq: number } | null;
  fitRequest: number;
  fit: () => void;
  // Of what is shown, the log's or the bag's: what the durations count on
  clock: number;
  now: number;
  line: TreeLine;
  banners: TreeBanner[];
  // The bag played back, else the live log
  bag: string | null;
  play: (bag: string | null) => void;
  playback: TreePlayback | null;
  recording: BehaviorTreeRecording['recording'];
  stopRecording: () => Promise<void>;
  // Recorded or played last: where the bags are browsed from
  bagsFrom: string;
  recorded: (path: string) => void;
}

// width: the widget's, in px
export function useBehaviorTree(config: BehaviorTreeConfig, width: number): ShownTree {
  const connection = useConnection();
  const [model, dispatch] = useReducer(reduce, EMPTY);
  const [status, setStatus] = useState<{ state: StreamStatus['state']; message: string }>({
    state: 'waiting',
    message: 'Connecting…',
  });
  // Chosen with the toolbar, over the config's
  const [chosenView, setChosenView] = useState<TreeView | null>(null);
  const [follow, setFollow] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<number>>(new Set());
  const [focus, setFocus] = useState<ShownTree['focus']>(null);
  const [fitRequest, setFitRequest] = useState(0);
  const [bag, setBag] = useState<string | null>(null);
  const [playback, setPlayback] = useState<Playback | null>(null);
  const playbackId = useRef<number | null>(null);
  const [recording, setRecording] = useState<ShownTree['recording']>(null);
  const [lastBag, setLastBag] = useState<string | null>(null);
  // Played, the slider moves smoothly
  const now = useServerNow(playback?.playing ? 250 : 1000);

  const topic = config.topic.trim();
  const tree = config.tree.trim();
  useEffect(() => {
    dispatch({ type: 'reset' });
    setRecording(null);
    setPlayback(null);
    playbackId.current = null;
    if (!topic && !bag) {
      setStatus({ state: 'error', message: 'No log topic: set one in edit mode' });
      return;
    }
    setStatus({ state: 'waiting', message: 'Connecting…' });
    const handlers: BehaviorTreeHandlers = {
      status: (state, message) => setStatus({ state, message }),
      tree: (info) => dispatch({ type: 'tree', tree: info }),
      update: (update) => dispatch({ type: 'update', update }),
      recording: setRecording,
      playback: (state) => setPlayback({ ...state, at: Date.now() }),
    };
    if (bag) {
      const { id, unsubscribe } = connection.subscribeBehaviorTreePlayback({ bag, topic, tree }, handlers);
      playbackId.current = id;
      return unsubscribe;
    }
    return connection.subscribeBehaviorTree({ topic, tree }, handlers);
  }, [connection, topic, tree, bag]);

  // Shown at once, as the server will have it
  const control = useCallback((request: BehaviorTreePlaybackRequest) => {
    if (playbackId.current === null) {
      return;
    }
    setPlayback(
      (current) =>
        current && {
          ...current,
          time: request.time ?? playbackTime(current),
          playing: request.playing ?? current.playing,
          speed: request.speed ?? current.speed,
          at: Date.now(),
        },
    );
    connection.controlBehaviorTreePlayback(playbackId.current, request);
  }, [connection]);

  const stopRecording = async () => {
    try {
      const path = await connection.recordBehaviorTree(topic, null);
      if (path) {
        setLastBag(path);
        notify(`Recorded ${topic} into ${path}`);
      }
    } catch (e) {
      notify(`Could not stop recording ${topic}: ${e instanceof Error ? e.message : e}`, 'error');
    }
  };

  // Another tree: what was chosen of the last one goes
  useEffect(() => {
    setSelected(null);
    setFolded(new Set());
  }, [model.version]);

  const fold = useCallback((node: number) => {
    setFolded((current) => {
      const next = new Set(current);
      if (!next.delete(node)) {
        next.add(node);
      }
      return next;
    });
  }, []);
  const show = useCallback((node: number) => {
    setSelected(node);
    setFocus((current) => ({ node, seq: (current?.seq ?? 0) + 1 }));
  }, []);

  const hasTree = model.treeSize > 0;
  const time = playback && playbackTime(playback);
  const clock = time ?? now;
  const line = treeSummary(model, status, clock);
  let message: string | null = null;
  if (!model.received) {
    message = status.state === 'error' ? status.message : 'Reading the tree…';
  } else if (model.nodes.length === 0) {
    message = tree
      ? 'The nodes will show as they change'
      : 'No tree file: the nodes will show as they change. Set the tree’s file in edit mode to see it whole';
  }
  return {
    topic,
    model,
    message,
    view: !hasTree ? 'list' : (chosenView ?? (config.view === 'auto' ? (width < NARROW_PX ? 'list' : 'graph') : config.view)),
    hasTree,
    setView: setChosenView,
    follow,
    setFollow,
    selected: selected !== null && model.nodes[selected] !== undefined ? selected : null,
    select: setSelected,
    show,
    folded,
    fold,
    focus,
    fitRequest,
    fit: () => {
      setFollow(false);
      setFitRequest((n) => n + 1);
    },
    clock,
    now,
    line: bag && playback && !playback.error ? { ...line, text: `${baseName(bag)}: ${line.text}` } : line,
    banners: treeBanners(model),
    bag,
    play: (path) => {
      setBag(path);
      if (path) {
        setLastBag(path);
      }
    },
    playback: playback && {
      playing: playback.playing,
      position: time! - playback.start,
      duration: playback.end - playback.start,
      rate: playback.speed,
      disabled: playback.end === 0,
      error: playback.error,
      onPlay: (playing) => control({ playing }),
      onSeek: (position) => control({ time: playback.start + position }),
      onRate: (speed) => control({ speed }),
    },
    recording,
    stopRecording,
    // A bag is a folder, or a file in one
    bagsFrom: lastBag?.replace(/\/+[^/]+\/*$/, '') || config.recordFolder,
    recorded: setLastBag,
  };
}

export interface TreeRecordingProps {
  topic: string;
  folder: string;
  onRecording: (path: string) => void;
  onClose: () => void;
}

export function useTreeRecording({ topic, folder, onRecording, onClose }: TreeRecordingProps) {
  const connection = useConnection();
  const [path, setPath] = useState(() => newBagPath(folder, 'behavior_tree'));
  const [options, setOptions] = useState<RecordOptions>(loadRecordOptions);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      const recorded = await connection.recordBehaviorTree(topic, path.trim(), options);
      saveRecordOptions(options);
      notify(`Recording ${topic} into ${recorded}`);
      onRecording(recorded ?? path);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStarting(false);
    }
  };
  return { path, setPath, options, setOptions, starting, error, ready: !starting && path.trim() !== '', start };
}

export const RECORDING_HINT =
  'recorded on the robot (ros2 bag record) until you stop it: to play back here, or with the ROS tools. The Rosbags widget lists it, and stops it too.';

export const behaviorTree: WidgetBase<BehaviorTreeConfig> = {
  type: 'behavior-tree',
  name: 'Behavior Tree Inspector',
  description: 'What a behavior tree is doing: its running branch, its nodes’ status, and their transitions.',
  icon: TreeIcon,
  defaultSize: { w: 8, h: 6 },
  minSize: { w: 3, h: 3 },
  roomy: true,
  properties: [
    {
      key: 'topic',
      label: 'Log topic',
      kind: 'topic',
      default: '/behavior_tree_log',
      topicTypes: ['nav2_msgs/msg/BehaviorTreeLog'],
      help: 'nav2_msgs/BehaviorTreeLog: Nav2’s bt_navigator logs its tree on /behavior_tree_log',
    },
    {
      key: 'tree',
      label: 'Tree file',
      kind: 'behavior-tree',
      default: '',
      placeholder: 'package://nav2_bt_navigator/behavior_trees/navigate_to_pose_w_replanning_and_recovery.xml',
      help: 'The XML of the tree the robot runs (/…, ~/…, package://…), or upload it. Without it, the nodes are listed as they change',
    },
    {
      key: 'view',
      label: 'View',
      kind: 'select',
      default: 'auto',
      options: [
        { value: 'auto', label: 'Automatic: the graph, the list when narrow' },
        { value: 'graph', label: 'Graph' },
        { value: 'list', label: 'List' },
      ],
      help: 'Its toolbar switches between them',
    },
    {
      key: 'direction',
      label: 'Graph direction',
      kind: 'select',
      default: 'vertical',
      options: [
        { value: 'vertical', label: 'Top to bottom' },
        { value: 'horizontal', label: 'Left to right' },
      ],
      visible: (config) => config.view !== 'list',
    },
    {
      key: 'showPorts',
      label: 'Show the ports in the graph',
      kind: 'boolean',
      default: false,
      help: 'The nodes’ parameters and blackboard entries ({goal}); their details show them anyway',
      visible: (config) => config.view !== 'list',
    },
    {
      key: 'recordFolder',
      label: 'Recordings folder',
      kind: 'string',
      default: '~/bags',
      help: 'Where the record button puts its rosbags, and the playback button looks for them first',
    },
  ],
};
