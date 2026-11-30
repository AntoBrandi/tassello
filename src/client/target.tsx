// What the widgets reach, through React's context: a target (a robot, 'local'
// for this server, and a ROS domain on it, see src/shared/robots.ts), its
// connection (connections.ts) and its REST API (api.ts).
//
// The page gives each widget, status widget and properties panel the target
// of its panel, or its own (a robot, a domain), and a multi-robot widget one
// per robot (RobotScope). A target the page cannot reach (a robot the hub
// does not have, a panel whose robot is not chosen yet) is never replaced by
// another: what is inside shows why instead.

import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { roleAtLeast, type Role } from '../shared/auth.ts';
import type { GraphSnapshot } from '../shared/monitor.ts';
import type { CommandState, NetworkUpdate, StreamStatus, TfFramesUpdate, TfUpdate } from '../shared/protocol.ts';
import {
  LOCAL_ROBOT,
  ownDomainTarget,
  resolveSelection,
  resolveTarget,
  targetKey,
  type PanelTargetFields,
  type RobotInfo,
  type RobotStatus,
  type Target,
  type TargetFields,
  type TargetResolution,
} from '../shared/robots.ts';
import { targetApi, type TargetApi } from './api.ts';
import { currentUser } from './auth.ts';
import type { Connection, ConnectionStatus } from './connection.ts';
import { connectionTo, HOME_TARGET, home, retain } from './connections.ts';
import { localRobot, robotName, useRobotList, useRobotStatusOf } from './robots.ts';

export interface TargetValue {
  target: Target;
  connection: Connection;
  api: TargetApi;
}

const TargetContext = createContext<TargetValue | null>(null);

let homeValue: TargetValue | null = null;

// Without a provider: this server, on its own domain
function fallback(): TargetValue {
  homeValue ??= { target: HOME_TARGET, connection: home(), api: targetApi(HOME_TARGET) };
  return homeValue;
}

export function useTargetValue(): TargetValue {
  return useContext(TargetContext) ?? fallback();
}

export function useTarget(): Target {
  return useTargetValue().target;
}

// The connection of what the widget reaches
export function useConnection(): Connection {
  return useTargetValue().connection;
}

// The REST API of what the widget reaches: its topics, files, uploads
export function useApi(): TargetApi {
  return useTargetValue().api;
}

// Its children reach the target, its connection kept open while they are
// there; made again for another target, so that nothing of the previous one
// lingers in them
export function TargetProvider({ target, children }: { target: Target; children: ReactNode }) {
  const key = targetKey(target);
  const value = useMemo<TargetValue>(() => ({ target, connection: connectionTo(target), api: targetApi(target) }), [key]);
  useEffect(() => retain(value.connection), [value.connection]);
  return (
    <TargetContext.Provider value={value}>
      <Fragment key={key}>{children}</Fragment>
    </TargetContext.Provider>
  );
}

// ── What a panel's widgets reach ──

interface PanelTargetValue {
  panel: PanelTargetFields;
  // The robot chosen in the top bar, for a panel whose robot is chosen when
  // viewing; null if none
  picked: string | null;
}

const PanelTargetContext = createContext<PanelTargetValue>({ panel: {}, picked: null });

export function PanelTargetProvider({
  panel,
  picked,
  children,
}: PanelTargetValue & { children: ReactNode }) {
  const value = useMemo(
    () => ({ panel: { robot: panel.robot, robotPicker: panel.robotPicker, domainId: panel.domainId }, picked }),
    [panel.robot, panel.robotPicker?.join(' '), panel.domainId, picked],
  );
  return <PanelTargetContext.Provider value={value}>{children}</PanelTargetContext.Provider>;
}

export function usePanelTarget(): PanelTargetValue {
  return useContext(PanelTargetContext);
}

// What an instance (a widget, a status widget; null: the panel itself) of
// the panel reaches; pending while a hub has not said which robots it has, or
// this server its own ROS domain
export type Reach = TargetResolution | { kind: 'pending' };

export function useReach(instance: TargetFields | null): Reach {
  const { panel, picked } = usePanelTarget();
  const { hub, loaded, robots } = useRobotList();
  const resolution = useMemo(
    () => resolveTarget(panel, picked, instance, robots),
    [panel, picked, instance?.robot, instance?.domainId, robots],
  );
  // The own domain of its robot: a domain named that is its own, one
  // connection. This server's is known once connected; a robot's once reached
  // (until then, not reached anyway).
  const robot = resolution.kind === 'target' ? resolution.target.robot : '';
  const serverDomainId = useSyncExternalStore(home().onStatusChange, () => home().serverDomainId);
  const robotDomainId = useRobotStatusOf(robot)?.domainId ?? null;
  return useMemo(() => {
    if (resolution.kind !== 'target') {
      return hub && !loaded ? { kind: 'pending' } : resolution;
    }
    const { target } = resolution;
    if (target.robot === LOCAL_ROBOT) {
      // Not opened on a domain that may turn out to be its own
      return target.domainId !== null && serverDomainId === null
        ? { kind: 'pending' }
        : { kind: 'target', target: ownDomainTarget(target, serverDomainId) };
    }
    return { kind: 'target', target: ownDomainTarget(target, robotDomainId) };
  }, [resolution, hub, loaded, serverDomainId, robotDomainId]);
}

export function reachKey(reach: Reach): string {
  return reach.kind === 'target' ? targetKey(reach.target) : `${reach.kind}:${'robot' in reach ? reach.robot : ''}`;
}

// What cannot be reached, said instead of what it would show
export function reachMessage(reach: Exclude<Reach, { kind: 'target' }>): string {
  switch (reach.kind) {
    case 'pending':
      return 'Connecting…';
    case 'unpicked':
      return 'Choose this panel’s robot, in the top bar';
    case 'unknown':
      return reach.reason;
  }
}

// Its children reach what the instance reaches, or say why they cannot
export function Reached({ reach, children }: { reach: Reach; children: ReactNode }) {
  if (reach.kind !== 'target') {
    return <div className={`widget-message${reach.kind === 'unknown' ? ' error' : ''}`}>{reachMessage(reach)}</div>;
  }
  return (
    <TargetProvider target={reach.target}>
      {children}
      <ReachProblem />
    </TargetProvider>
  );
}

// Over a widget whose robot is not reached: why
function ReachProblem() {
  const connection = useConnection();
  const status = useConnectionStatus();
  if (status !== 'closed' || !connection.problem || connection.target.robot === LOCAL_ROBOT) {
    return null;
  }
  return (
    <div className="reach-problem" role="status">
      <span>{connection.problem}</span>
    </div>
  );
}

// ── Several robots ──

// A multi-robot widget's part for one robot: what is inside reaches it (on
// its own domain unless given), or says why it cannot
export function RobotScope({ robot, domainId = null, children }: { robot: string; domainId?: number | null; children: ReactNode }) {
  // Its own robot: the panel's is not used
  const reach = useReach({ robot, domainId: domainId ?? undefined });
  return <Reached reach={reach}>{children}</Reached>;
}

// The robots of a selection ('*', '#tag', ids, 'local'), those the user's
// role reaches, in its order
export function useRobots(selection: readonly string[]): RobotInfo[] {
  const { robots } = useRobotList();
  const key = selection.join(' ');
  return useMemo(() => resolveSelection(selection, robots, localRobot()), [key, robots]);
}

// The robot the widget reaches
export function useRobot(): RobotInfo {
  const { robot } = useTarget();
  const { robots } = useRobotList();
  return useMemo(
    () =>
      robot === LOCAL_ROBOT
        ? localRobot()
        : (robots.find((r) => r.id === robot) ?? { id: robot, name: robotName(robot, robots), tags: [], minRole: 'viewer' }),
    [robot, robots],
  );
}

// How the hub reaches a robot (the widget's if not given); null for this
// server, or one not known
export function useRobotStatus(robot?: string): RobotStatus | null {
  const reached = useTarget().robot;
  return useRobotStatusOf(robot ?? reached);
}

// ── The connection's state, and the user's role there ──

export function useConnectionStatusOf(connection: Connection): ConnectionStatus {
  return useSyncExternalStore(connection.onStatusChange, () => connection.status);
}

export function useConnectionStatus(): ConnectionStatus {
  return useConnectionStatusOf(useConnection());
}

// Whether the user may do what takes that role, where the widget reaches: on
// a robot, their role never above the hub's token's
export function useMay(role: Role): boolean {
  const connection = useConnection();
  useConnectionStatusOf(connection);
  const user = connection.user ?? currentUser();
  return user !== null && roleAtLeast(user.role, role);
}

// ── ROS ──

// The latest pose of source in target, null until the first arrives or when
// target or source is empty
export function useTf(target: string, source: string, rate = 10): TfUpdate | null {
  const connection = useConnection();
  const [update, setUpdate] = useState<TfUpdate | null>(null);
  useEffect(() => {
    setUpdate(null);
    if (!target.trim() || !source.trim()) {
      return;
    }
    return connection.subscribeTf({ targetFrame: target.trim(), sourceFrame: source.trim(), rate }, setUpdate);
  }, [connection, target, source, rate]);
  return update;
}

// Every TF frame, with its pose in fixedFrame (none if empty), at most `rate`
// times a second: null until the first update
export function useTfFrames(fixedFrame = '', rate = 1): TfFramesUpdate | null {
  const connection = useConnection();
  const [update, setUpdate] = useState<TfFramesUpdate | null>(null);
  useEffect(() => {
    setUpdate(null);
    return connection.subscribeTfFrames({ fixedFrame: fixedFrame.trim(), rate }, setUpdate);
  }, [connection, fixedFrame, rate]);
  return update;
}

export interface TopicState<T> {
  // The latest message, as JSON (numeric arrays as arrays, 64 bit integers as
  // numbers), null until the first
  message: T | null;
  // e.g. std_msgs/msg/String
  messageType: string | null;
  status: StreamStatus['state'];
  // Why there is no message, if known
  error: string;
}

// The time of the server the widget reaches (its clock, as the times it
// sends are), again every periodMs
export function useServerNow(periodMs: number): number {
  const connection = useConnection();
  const [now, setNow] = useState(() => connection.serverNow());
  useEffect(() => {
    const timer = setInterval(() => setNow(connection.serverNow()), periodMs);
    return () => clearInterval(timer);
  }, [connection, periodMs]);
  return now;
}

// The ROS graph of what the widget reaches (its topics, services, actions,
// nodes), as it changes; null until it comes. While not enabled, the last
// one, no longer followed.
export function useGraph(enabled = true): GraphSnapshot | null {
  const connection = useConnection();
  const [graph, setGraph] = useState<GraphSnapshot | null>(null);
  useEffect(() => (enabled ? connection.subscribeGraph(setGraph) : undefined), [connection, enabled]);
  return graph;
}

// The networks of what the widget reaches, as they change; null until they
// come. scan: whether the Wi-Fi networks around are looked for too
export function useNetwork({ scan = true }: { scan?: boolean } = {}): NetworkUpdate | null {
  const connection = useConnection();
  const [network, setNetwork] = useState<NetworkUpdate | null>(null);
  useEffect(() => connection.subscribeNetwork(setNetwork, { scan }), [connection, scan]);
  return network;
}

// The latest message of any topic, at most maxRate a second: e.g.
// useTopic<{ data: number }>('/battery_percentage').message?.data
export function useTopic<T = unknown>(topic: string, maxRate = 10): TopicState<T> {
  const connection = useConnection();
  const [state, setState] = useState<TopicState<T>>({ message: null, messageType: null, status: 'waiting', error: '' });
  useEffect(() => {
    setState({ message: null, messageType: null, status: 'waiting', error: '' });
    if (!topic.trim()) {
      return;
    }
    return connection.subscribeTopic(
      { topic: topic.trim(), maxRate },
      {
        status: (status, error) => setState((previous) => ({ ...previous, status, error })),
        message: (messageType, message) =>
          setState({ message: message as T, messageType, status: 'streaming', error: '' }),
      },
    );
  }, [connection, topic, maxRate]);
  return state;
}

// The last run of a button's command, on the robot it runs on ('local': this
// server, the default): known to this server, which runs them (or has its
// robots run them)
export function useCommandState(panelId: string, widgetId: string, robot?: string): CommandState | undefined {
  const connection = home();
  return useSyncExternalStore(connection.onCommandsChange, () => connection.commandState(panelId, widgetId, robot));
}
