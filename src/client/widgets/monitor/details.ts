// What the monitor shows of a topic, a service or an action, as the ros2 verbs
// do, but for its drawing: the messages, figures and endpoints of a topic, what
// is published on it; a service's calls; an action's goals. What is edited of
// them is kept while the page lives.

import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType, type SVGProps } from 'react';

import type { ActionGoal, InterfaceInfo, PublishQos, TopicDetails, TopicEcho, TopicEndpoint, TopicStats } from '../../../shared/monitor.ts';
import { targetKey } from '../../../shared/robots.ts';
import type { Dialogs } from '../../dialogs.tsx';
import { BoltIcon, CodeIcon, FlagIcon, InfoIcon, LogsIcon, SendIcon } from '../../icons.tsx';
import { notify } from '../../notifications.tsx';
import { useConnection, useServerNow, useTarget } from '../../target.tsx';
import { copyText } from '../file_manager/folders.ts';
import {
  cancelCodeText,
  formatBytes,
  formatRate,
  formatSeconds,
  GOAL_DONE,
  goalTone,
  hasTruncated,
  policyName,
  qosDuration,
  type Entry,
} from './model.ts';
import type { Publishings } from './publishing.ts';

// An interface's definition and schemas, null while asked; its error if it
// could not be had
export function useInterface(type: string | null): { info: InterfaceInfo | null; error: string | null } {
  const connection = useConnection();
  const [state, setState] = useState<{ info: InterfaceInfo | null; error: string | null; type: string | null }>({
    info: null,
    error: null,
    type: null,
  });
  useEffect(() => {
    if (!type) {
      return;
    }
    let live = true;
    connection.interfaceInfo(type).then(
      (info) => live && setState({ info, error: null, type }),
      (e: unknown) => live && setState({ info: null, error: e instanceof Error ? e.message : String(e), type }),
    );
    return () => {
      live = false;
    };
  }, [connection, type]);
  return state.type === type ? state : { info: null, error: null };
}

export function copy(text: string, what: string): void {
  copyText(text).then(
    () => notify(`Copied ${what}`),
    (e: unknown) => notify(`Could not copy ${what}: ${e instanceof Error ? e.message : e}`, 'error'),
  );
}

export interface Tab<T extends string> {
  id: T;
  label: string;
  title: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
}

// ── A topic ──

export type TopicTab = 'echo' | 'rate' | 'info' | 'publish' | 'type';

export const TOPIC_TABS: Tab<TopicTab>[] = [
  { id: 'echo', label: 'Echo', title: 'Its messages (ros2 topic echo)', Icon: LogsIcon },
  { id: 'rate', label: 'Rate', title: 'Their rate, bandwidth and delay (ros2 topic hz, bw, delay)', Icon: BoltIcon },
  { id: 'info', label: 'Info', title: 'Its publishers and subscriptions, with their QoS (ros2 topic info -v)', Icon: InfoIcon },
  { id: 'publish', label: 'Publish', title: 'Publish a message (ros2 topic pub)', Icon: SendIcon },
  { id: 'type', label: 'Type', title: 'Its type’s definition (ros2 interface show)', Icon: CodeIcon },
];

// Echoes kept to go back through while paused
const HISTORY = 100;
export const TRUNCATE_OPTIONS = [16, 128, 1000, 10_000];
export const WINDOW_OPTIONS = [10, 100, 1000, 10_000];

// What a page publishes on a topic, kept while it lives: the message edited,
// how often
export interface TopicDraft {
  message: unknown;
  mode: 'once' | 'rate';
  rate: string;
  times: string;
  qos: PublishQos;
}

// By target, topic and type
const topicDrafts = new Map<string, TopicDraft>();

// The options, and the value chosen if another (the widget's property)
export function withValue(options: number[], value: number): number[] {
  return [...new Set([...options, value])].sort((a, b) => a - b);
}

export function clock(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

function spreadText(spread: { mean: number; min: number; max: number; stdDev: number }, format: (v: number) => string): string {
  return `min ${format(spread.min)} · max ${format(spread.max)} · std dev ${format(spread.stdDev)}`;
}

// No message for this long: the figures are of the past
function silence(stats: TopicStats | null, now: number): number | null {
  if (!stats?.lastAt) {
    return null;
  }
  const quiet = (now - stats.lastAt) / 1000;
  const expected = stats.interval ? stats.interval.mean * 3 : 2;
  return quiet > Math.max(2, expected) ? quiet : null;
}

export interface Figure {
  label: string;
  value: string;
  detail?: string;
  // Of the past
  stale: boolean;
}

// ros2 topic hz, bw and delay; null: no message yet
export function useFigures(stats: TopicStats | null, hasHeader: boolean): Figure[] | null {
  const now = useServerNow(500);
  if (!stats || stats.received === 0) {
    return null;
  }
  const quiet = silence(stats, now);
  return [
    {
      label: 'Rate',
      value: stats.rate !== null ? formatRate(stats.rate) : '—',
      detail: stats.interval
        ? `Between messages: ${formatSeconds(stats.interval.mean)} on average, ${spreadText(stats.interval, formatSeconds)}`
        : 'Two messages are needed',
      stale: quiet !== null,
    },
    {
      label: 'Bandwidth',
      value: stats.bandwidth !== null ? `${formatBytes(stats.bandwidth)}/s` : '—',
      detail: stats.size ? `Messages: ${formatBytes(stats.size.mean)} on average, ${spreadText(stats.size, formatBytes)}` : undefined,
      stale: false,
    },
    {
      label: 'Delay',
      value: stats.delay ? formatSeconds(stats.delay.mean) : '—',
      detail: stats.delay
        ? `From header.stamp to arrival, on the ROS clock: ${spreadText(stats.delay, formatSeconds)}`
        : hasHeader
          ? 'Waiting for messages'
          : 'Its messages have no header to stamp them (ros2 topic delay needs one)',
      stale: false,
    },
    {
      label: 'Received',
      value: stats.received.toLocaleString(),
      detail: `${quiet ? `None for ${formatSeconds(quiet)}` : `The latest ${formatSeconds(Math.max(0, (now - (stats.lastAt ?? now)) / 1000))} ago`} · figures of the latest ${stats.window.toLocaleString()}`,
      stale: quiet !== null,
    },
  ];
}

export interface Echoes {
  echoes: TopicEcho[];
  stats: TopicStats | null;
  status: { state: string; message: string };
  paused: boolean;
  onPause: () => void;
  field: string;
  onField: (field: string) => void;
  truncate: number;
  onTruncate: (truncate: number) => void;
}

// A topic's messages and figures while followed; paused, the messages that
// come are not kept
export function useEchoes(topic: string, following: boolean, window: number, truncate: number): Echoes {
  const connection = useConnection();
  const [truncateLength, setTruncateLength] = useState(truncate);
  const [field, setField] = useState('');
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const [echoes, setEchoes] = useState<TopicEcho[]>([]);
  const [stats, setStats] = useState<TopicStats | null>(null);
  const [status, setStatus] = useState({ state: 'waiting', message: '' });

  useEffect(() => setTruncateLength(truncate), [truncate]);
  useEffect(() => {
    if (!following) {
      return;
    }
    setStats(null);
    setStatus({ state: 'waiting', message: '' });
    return connection.subscribeTopicMonitor(
      { topic, window, echo: { field, truncate: truncateLength } },
      {
        status: (state, message) => setStatus({ state, message }),
        stats: setStats,
        echo: (echo) => {
          if (!pausedRef.current) {
            setEchoes((list) => [...list.slice(-(HISTORY - 1)), echo]);
          }
        },
      },
    );
  }, [connection, topic, following, window, field, truncateLength]);

  // Other messages: those of before are not of them
  useEffect(() => setEchoes([]), [topic, field, truncateLength]);

  return {
    echoes,
    stats,
    status,
    paused,
    onPause: () => setPaused((p) => !p),
    field,
    onField: setField,
    truncate: truncateLength,
    onTruncate: setTruncateLength,
  };
}

// The message shown of them: the latest, or the one gone back to while paused
export function useShownEcho({ echoes, stats, paused, field }: Pick<Echoes, 'echoes' | 'stats' | 'paused' | 'field'>) {
  const [index, setIndex] = useState<number | null>(null);
  useEffect(() => {
    if (!paused) {
      setIndex(null);
    }
  }, [paused]);
  const at = index ?? echoes.length - 1;
  const shown = echoes[at] as TopicEcho | undefined;
  const cut = shown ? hasTruncated(shown.message) : false;
  return {
    shown,
    at,
    goTo: setIndex,
    // As it came
    facts: shown
      ? {
          seq: `#${shown.seq.toLocaleString()}`,
          at: clock(shown.receivedAt),
          size: formatBytes(shown.size),
          rate: stats?.rate != null && !paused ? formatRate(stats.rate) : null,
        }
      : null,
    // Why it cannot be published again; null: it can
    unpublishable: cut
      ? 'Parts of it are cut: show its lists whole to publish it'
      : field
        ? 'Publish whole messages: clear the field first'
        : !shown || shown.message === undefined
          ? 'No message yet'
          : null,
  };
}

export function useTopicInfo(topic: string): TopicDetails | null {
  const connection = useConnection();
  const [details, setDetails] = useState<TopicDetails | null>(null);
  useEffect(() => {
    setDetails(null);
    return connection.subscribeTopicInfo(topic, setDetails);
  }, [connection, topic]);
  return details;
}

export function endpointTypes(details: TopicDetails): string[] {
  return [...new Set([...details.publishers, ...details.subscriptions].map((e) => e.type))];
}

export function endpointFacts({ type, qos }: TopicEndpoint): [name: string, value: string][] {
  return [
    ['Type', type],
    ['Reliability', policyName(qos.reliability)],
    ['Durability', policyName(qos.durability)],
    ['History (depth)', `${policyName(qos.history)}${qos.depth > 0 ? ` (${qos.depth})` : ''}`],
    ['Deadline', qosDuration(qos.deadline)],
    ['Lifespan', qosDuration(qos.lifespan)],
    ['Liveliness', policyName(qos.liveliness)],
    ['Liveliness lease', qosDuration(qos.leaseDuration)],
  ];
}

const DEFAULT_QOS: PublishQos = { reliability: 'auto', durability: 'auto', depth: 10 };

export const RELIABILITIES: { value: PublishQos['reliability']; label: string }[] = [
  { value: 'auto', label: 'Auto: reliable' },
  { value: 'reliable', label: 'Reliable' },
  { value: 'best_effort', label: 'Best effort' },
];
export const DURABILITIES: { value: PublishQos['durability']; label: string }[] = [
  { value: 'auto', label: 'Auto: as the subscriptions' },
  { value: 'volatile', label: 'Volatile' },
  { value: 'transient_local', label: 'Transient local (latched)' },
];

// Kept while the page lives, by target, topic and type
export function useTopicDraft(topic: string, type: string) {
  const draftKey = `${targetKey(useTarget())} ${topic} ${type}`;
  const [draft, setDraft] = useState<TopicDraft | null>(() => topicDrafts.get(draftKey) ?? null);
  const save = (next: TopicDraft) => {
    topicDrafts.set(draftKey, next);
    setDraft(next);
  };
  return {
    draft,
    save,
    // Another's, to edit and publish
    take: (message: unknown) => save({ ...(draft ?? { mode: 'once', rate: '10', times: '', qos: DEFAULT_QOS }), message }),
  };
}

export function usePublish(topic: string, type: string, draft: TopicDraft | null, onDraft: (draft: TopicDraft) => void, publishings: Publishings) {
  const { info, error } = useInterface(type || null);
  useSyncExternalStore(publishings.subscribe, publishings.list);
  const publishing = publishings.get(topic);
  const part = info?.parts[0];
  const current: TopicDraft = draft ?? { message: part?.default, mode: 'once', rate: '10', times: '', qos: DEFAULT_QOS };
  const running = publishing !== undefined && !publishing.state.done;
  const update = (change: Partial<TopicDraft>) => onDraft({ ...current, ...change });
  const rate = Number(current.rate);
  const times = current.times.trim() ? Number(current.times) : 0;
  const invalid =
    current.mode === 'rate' && (!(rate > 0) || rate > 1000 || !Number.isInteger(times) || times < 0)
      ? 'The rate must be above 0 and at most 1000, the count a whole number'
      : null;

  const start = () =>
    publishings.start({
      topic,
      messageType: type,
      message: current.message,
      rate: current.mode === 'once' ? 0 : rate,
      times: current.mode === 'once' ? 1 : times,
      qos: current.qos,
    });

  let line: { text: string; tone: string } | null = null;
  if (publishing?.state.error) {
    line = { text: publishing.state.error, tone: 'failed' };
  } else if (publishing) {
    const { count, done } = publishing.state;
    const messages = `${count.toLocaleString()} message${count === 1 ? '' : 's'}`;
    line = done ? { text: `Published ${messages}`, tone: 'on' } : { text: `Publishing: ${messages} so far`, tone: 'busy' };
  }

  return {
    info,
    part,
    // Instead of the form
    missing: !type
      ? { text: 'Its type is not known: nobody publishes or subscribes to it' }
      : error
        ? { text: error, error: true }
        : !part
          ? { text: 'Reading its definition…' }
          : null,
    draft: current,
    update,
    running,
    invalid,
    start,
    stop: () => publishings.stop(topic),
    startLabel: current.mode === 'once' ? 'Publish' : 'Start publishing',
    line,
    qosText: `QoS: ${
      current.qos.reliability === 'auto' && current.qos.durability === 'auto'
        ? 'matching the subscriptions'
        : `${policyName(current.qos.reliability)}, ${policyName(current.qos.durability)}`
    }, depth ${current.qos.depth}`,
    setDepth: (text: string) =>
      update({ qos: { ...current.qos, depth: Math.max(1, Math.min(1000, Math.round(Number(text)) || 1)) } }),
  };
}

export function useTopicDetails(topic: Entry, initialTab: TopicTab, window: number, truncate: number) {
  const [tab, setTab] = useState<TopicTab>(initialTab);
  const type = topic.types[0] ?? '';
  const [windowSize, setWindowSize] = useState(window);
  useEffect(() => setWindowSize(window), [window]);
  // One subscription for both tabs, which keeps its figures
  const echoes = useEchoes(topic.name, tab === 'echo' || tab === 'rate', windowSize, truncate);
  const { info } = useInterface(tab === 'rate' && type ? type : null);
  const { draft, save, take } = useTopicDraft(topic.name, type);
  return {
    tab,
    setTab,
    type,
    windowSize,
    setWindowSize,
    echoes,
    hasHeader: info?.schemas[type]?.fields[0]?.type === 'std_msgs/msg/Header',
    draft,
    saveDraft: save,
    publishMessage: (message: unknown) => {
      take(message);
      setTab('publish');
    },
  };
}

// ── A service ──

export type ServiceTab = 'call' | 'info' | 'echo' | 'type';

export const SERVICE_TABS: Tab<ServiceTab>[] = [
  { id: 'call', label: 'Call', title: 'Call it (ros2 service call)', Icon: SendIcon },
  { id: 'info', label: 'Info', title: 'The nodes serving and using it (ros2 service info)', Icon: InfoIcon },
  { id: 'echo', label: 'Echo', title: 'Its requests and responses as they go (ros2 service echo)', Icon: LogsIcon },
  { id: 'type', label: 'Type', title: 'Its type’s definition (ros2 interface show)', Icon: CodeIcon },
];

interface ServiceDraft {
  request: unknown;
  repeat: boolean;
  rate: string;
  timeout: string;
}

// Of the page's services, kept while it lives: by target, service and type
const serviceDrafts = new Map<string, ServiceDraft>();

interface Call {
  // On the page's clock
  at: number;
  ms: number;
  response: unknown;
  error: string | null;
}

export function useServiceCall(service: string, type: string) {
  const connection = useConnection();
  const target = useTarget();
  const { info, error } = useInterface(type || null);
  const key = `${targetKey(target)} ${service} ${type}`;
  const [draft, setDraft] = useState<ServiceDraft | null>(() => serviceDrafts.get(key) ?? null);
  const [calling, setCalling] = useState(false);
  const [repeating, setRepeating] = useState(false);
  const [last, setLast] = useState<Call | null>(null);
  const [count, setCount] = useState(0);
  // The repetition going on: what stops it
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRef.current?.(), []);

  const request = info?.parts[0];
  const current: ServiceDraft = draft ?? { request: request?.default, repeat: false, rate: '1', timeout: '5' };
  const update = (change: Partial<ServiceDraft>) => {
    const next = { ...current, ...change };
    serviceDrafts.set(key, next);
    setDraft(next);
  };
  const timeoutMs = Math.round(Number(current.timeout) * 1000);
  const rate = Number(current.rate);
  const invalid =
    !(timeoutMs > 0) || timeoutMs > 60_000
      ? 'The timeout must be above 0 and at most 60 s'
      : current.repeat && (!(rate > 0) || rate > 100)
        ? 'The rate must be above 0 and at most 100'
        : null;

  const callOnce = async (): Promise<void> => {
    const at = Date.now();
    try {
      const response = await connection.callService(service, type, current.request, timeoutMs, { checked: true });
      setLast({ at, ms: Date.now() - at, response, error: null });
    } catch (e) {
      setLast({ at, ms: Date.now() - at, response: null, error: e instanceof Error ? e.message : String(e) });
    }
    setCount((c) => c + 1);
  };

  const start = () => {
    if (!current.repeat) {
      setCalling(true);
      void callOnce().finally(() => setCalling(false));
      return;
    }
    // ros2 service call --rate: one after the other, at most at the rate
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const loop = async () => {
      const started = Date.now();
      await callOnce();
      if (!stopped) {
        timer = setTimeout(loop, Math.max(0, 1000 / rate - (Date.now() - started)));
      }
    };
    stopRef.current = () => {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
      }
      stopRef.current = null;
      setRepeating(false);
    };
    setRepeating(true);
    setCount(0);
    void loop();
  };

  // While it goes on, nothing of it is edited
  const busy = calling || repeating;
  return {
    info,
    request,
    missing: !type
      ? { text: 'Its type is not known' }
      : error
        ? { text: error, error: true }
        : !request
          ? { text: 'Reading its definition…' }
          : null,
    draft: current,
    update,
    invalid,
    calling,
    repeating,
    busy,
    start,
    stop: () => stopRef.current?.(),
    startLabel: calling ? 'Calling…' : current.repeat ? 'Start calling' : 'Call',
    count,
    last: last && {
      error: last.error,
      response: last.response,
      detail: `${new Date(last.at).toLocaleTimeString()} · ${formatSeconds(last.ms / 1000)}${count > 1 ? ` · call ${count.toLocaleString()}` : ''}`,
    },
  };
}

export function noEvents(topic: string): string {
  return `No events: its node does not introspect it. Since Jazzy, a node does with configure_introspection; then its requests and responses are published on ${topic}.`;
}

// ── An action ──

export type ActionTab = 'goals' | 'send' | 'info' | 'type';

export const ACTION_TABS: Tab<ActionTab>[] = [
  { id: 'goals', label: 'Goals', title: 'What its servers are doing: every goal, whoever sent it', Icon: FlagIcon },
  { id: 'send', label: 'Send', title: 'Send a goal (ros2 action send_goal)', Icon: SendIcon },
  { id: 'info', label: 'Info', title: 'The nodes serving and using it (ros2 action info)', Icon: InfoIcon },
  { id: 'type', label: 'Type', title: 'Its type’s definition (ros2 interface show)', Icon: CodeIcon },
];

// By target, action and type
const goalDrafts = new Map<string, unknown>();

export function useCancelGoal(action: string, type: string, dialogs: Pick<Dialogs, 'confirm'>): (goal: string | null) => void {
  const connection = useConnection();
  return (goal) => {
    void (async () => {
      if (
        goal === null &&
        !(await dialogs.confirm({
          title: `Cancel every goal of ${action}?`,
          message: 'Those of every node, not only the dashboard’s.',
          confirmLabel: 'Cancel them',
          danger: true,
        }))
      ) {
        return;
      }
      try {
        const result = await connection.cancelGoal(action, type, goal);
        if (result.code === 0) {
          notify(goal === null ? `Canceling ${result.canceling.length} goal${result.canceling.length === 1 ? '' : 's'}` : 'Canceling the goal');
        } else {
          notify(cancelCodeText(result.code), 'error');
        }
      } catch (e) {
        notify(`Could not cancel: ${e instanceof Error ? e.message : e}`, 'error');
      }
    })();
  };
}

// The goals of an action, whoever sent them, while followed
export function useGoals(action: string, type: string, following: boolean) {
  const connection = useConnection();
  const [goals, setGoals] = useState<ActionGoal[] | null>(null);
  const [status, setStatus] = useState({ state: 'waiting', message: '' });
  useEffect(() => {
    if (!following) {
      return;
    }
    setGoals(null);
    return connection.subscribeAction(
      { action: action, actionType: type },
      {
        status: (state, message) => setStatus({ state, message }),
        goals: setGoals,
      },
    );
  }, [connection, action, type, following]);

  return { goals, status };
}

export function goalTexts(goal: ActionGoal, now: number) {
  const done = GOAL_DONE.has(goal.status);
  // The server's clock: a simulation's, maybe
  const age = (now - goal.acceptedAt) / 1000;
  return {
    done,
    tone: goalTone(goal.status),
    since: !done && age >= 0 && age < 86_400 ? `for ${formatSeconds(age)}` : new Date(goal.acceptedAt).toLocaleTimeString(),
  };
}

export function goalsText(goals: ActionGoal[]): { running: number; text: string } {
  const running = goals.filter((g) => !GOAL_DONE.has(g.status)).length;
  return {
    running,
    text: `${running > 0 ? `${running} running` : 'None running'}${goals.length > running ? ` · ${goals.length - running} done` : ''}`,
  };
}

export function useSendGoal(action: string, type: string, goals: ActionGoal[] | null) {
  const connection = useConnection();
  const { info, error } = useInterface(type || null);
  const key = `${targetKey(useTarget())} ${action} ${type}`;
  const [value, setValue] = useState<unknown>(() => goalDrafts.get(key));
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const part = info?.parts.find((p) => p.name === 'goal');
  const goal = value === undefined ? part?.default : value;
  const latest = sent ? goals?.find((g) => g.id === sent) : undefined;
  const send = () => {
    setSending(true);
    setFailure(null);
    connection
      .sendGoal(action, type, goal)
      .then(
        (id) => setSent(id),
        (e: unknown) => setFailure(e instanceof Error ? e.message : String(e)),
      )
      .finally(() => setSending(false));
  };
  return {
    info,
    part,
    missing: !type
      ? { text: 'Its type is not known' }
      : error
        ? { text: error, error: true }
        : !part
          ? { text: 'Reading its definition…' }
          : null,
    goal,
    edit: (next: unknown) => {
      goalDrafts.set(key, next);
      setValue(next);
    },
    sending,
    send,
    failure,
    latest,
    // Its status has not come yet
    waiting: sent !== null && !latest,
  };
}
