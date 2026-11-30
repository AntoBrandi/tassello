// One WebSocket connection, i.e. one open dashboard page: dispatches its
// messages and owns what it started (teleop streams, subscriptions), released
// when it closes. Its user is who signed in on the page: each message needs a
// role (requiredRole), those of a lower one are refused.

import { randomUUID } from 'node:crypto';

import { WebSocket } from 'ws';

import { notAllowedMessage, requiredRole, roleAtLeast, type AuthUser, type Role } from '../shared/auth.ts';
import type { RobotInfo, RobotStatus } from '../shared/robots.ts';
import { MAX_TRUNCATE, MAX_WINDOW } from '../shared/monitor.ts';
import { RELAY_ACTIONS, type MuxControl, type RelayAction } from '../shared/twist_mux.ts';
import {
  PROTOCOL_VERSION,
  FRAME_HEADER_BYTES,
  type ClientMessage,
  type GridStyle,
  type ImageTransport,
  type PointsChannel,
  type ServerMessage,
} from '../shared/protocol.ts';
import type { PluginSession } from './api.ts';
import type { ArmWatcher } from './arm.ts';
import type { BehaviorTreeFiles } from './behavior_tree_files.ts';
import type { BehaviorTreePlayback } from './behavior_tree_playback.ts';
import type { CommandRunner } from './commands.ts';
import type { RosServices } from './domains.ts';
import { seesPanel, type PanelRoles } from './panels.ts';
import type { Consumer, EncodedFrame, FrameSink, StreamState } from './frame_stream.ts';
import type { Networking } from './networking.ts';
import { checkRequest, deviceOfAddress } from './networking_format.ts';
import type { PluginHost } from './plugins.ts';
import { checkBagsRequest, checkRecordOptions } from './rosbag_format.ts';
import type { SystemMonitor } from './system.ts';
import type { SystemdServices } from './systemd.ts';
import type { Terminals, TerminalView } from './terminals.ts';
import { errorMessage, toJson } from './util.ts';

// What a page reaches: the ROS side of its panel's domain, the rest shared
export interface SessionServices extends RosServices {
  // Its panel's ROS domain (ROS_DOMAIN_ID), and what its programs run with
  domainId: number;
  domainEnv: Record<string, string>;
  // The server's own domain
  serverDomainId: number;
  commands: CommandRunner;
  systemd: SystemdServices;
  terminals: Terminals;
  networking: Networking;
  behaviorTreeFiles: BehaviorTreeFiles;
  system: SystemMonitor;
  plugins: PluginHost;
  // Who sees each panel: its commands are theirs only
  panelRoles: PanelRoles;
  hostname: string;
  // A hub's robots (tassello --hub), null if not a hub
  robots: RobotsWatch | null;
}

// A hub's robots, as each role sees them
export interface RobotsWatch {
  robotsFor(role: Role): RobotInfo[];
  statusesFor(role: Role): RobotStatus[];
  // Told when they change; returns what stops it
  onChange(listener: () => void): () => void;
}

// The same error is reported to the page at most this often: a teleop widget
// publishing on an invalid topic would otherwise report it 10 times a second
const ERROR_REPEAT_MS = 5000;
const TRANSPORTS: ImageTransport[] = ['auto', 'raw', 'compressed'];
const GRID_STYLES: GridStyle[] = ['map', 'costmap'];
const POINTS_CHANNELS: PointsChannel[] = ['auto', 'rgb', 'intensity', 'none'];
// Of a points stream: a page draws them, it does not measure them
const MAX_POINTS = 500_000;
// Of an octomap stream: each is drawn as a cube
const MAX_VOXELS = 1_000_000;
// Jog speeds, rad/s or m/s: the arm's own limits are lower
const MAX_JOINT_SPEED = 5;
const MAX_CARTESIAN_SPEED = 0.5;

// Message fields, checked: the page is trusted to be ours, not to be right
function string(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${field} must be a non-empty string`);
  }
  return value.trim();
}

function number(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

function velocity(value: unknown): number {
  return number(value, -100, 100, 0);
}

function optionalString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

// The value if one of these, else the first
function oneOf<T extends string>(value: unknown, values: readonly T[]): T {
  return values.includes(value as T) ? (value as T) : values[0];
}

function strings(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) {
    throw new Error(`${field} must be a list of strings`);
  }
  return value.map((v: string) => v.trim()).filter(Boolean);
}

// The messages answered with a result (answer)
const ANSWERED = new Set<ClientMessage['type']>([
  'action.cancel',
  'action.send',
  'bags.action',
  'bt.file.save',
  'bt.record',
  'interface.get',
  'network.action',
  'params.dump',
  'params.load',
  'params.set',
  'plugin.request',
  'ros.call',
  'twistmux.control',
]);

// What a page asks of a twist_mux, checked
function muxControl(value: unknown): MuxControl {
  const control = (value ?? {}) as Record<string, unknown>;
  if (control.kind === 'relay' && RELAY_ACTIONS.includes(control.action as RelayAction)) {
    return { kind: 'relay', action: control.action as RelayAction };
  }
  if (control.kind === 'lock' && typeof control.lock === 'string' && typeof control.locked === 'boolean') {
    return { kind: 'lock', lock: control.lock, locked: control.locked };
  }
  throw new Error('Invalid twist_mux control');
}

// A terminal's name, chosen by the page
const TERMINAL_NAME = /^[\w-]{1,64}$/;

function subscriptionId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new Error('Invalid subscription id');
  }
  return value;
}

export class Session implements FrameSink, PluginSession {
  readonly id = randomUUID();
  // Its panel's ROS domain
  readonly domainId: number;
  private readonly ws: WebSocket;
  private readonly services: SessionServices;
  // Every subscription, by id: what ends it
  private readonly subscriptions = new Map<number, () => void>();
  // Those that stream frames, to acknowledge them
  private readonly consumers = new Map<number, Consumer>();
  // The arm subscriptions, for their jogs
  private readonly arms = new Map<number, ArmWatcher>();
  // The behavior tree playbacks, for their controls
  private readonly playbacks = new Map<number, BehaviorTreePlayback>();
  // The terminals, for what is typed in them
  private readonly terminals = new Map<number, TerminalView>();
  // Who signed in on the page
  readonly user: AuthUser;
  // Each message: the page is in use, its session not idle
  private readonly onActivity: () => void;
  // The server's address the page reached: the interface it comes through
  private readonly localAddress: string | null;
  private lastError = { message: '', at: 0 };

  constructor(
    ws: WebSocket,
    services: SessionServices,
    user: AuthUser,
    onActivity: () => void,
    localAddress: string | null,
  ) {
    this.ws = ws;
    this.services = services;
    this.domainId = services.domainId;
    this.user = user;
    this.onActivity = onActivity;
    this.localAddress = localAddress;
    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        this.onMessage(data.toString());
      }
    });
    this.send({
      type: 'hello',
      clientId: this.id,
      hostname: services.hostname,
      time: Date.now(),
      user,
      domainId: services.domainId,
      serverDomainId: services.serverDomainId,
      protocol: PROTOCOL_VERSION,
    });
    this.send({
      type: 'commands',
      // A hub's users see its panels' commands, not this server's (on the
      // hub's own connection)
      states: this.viaHub
        ? []
        : services.commands.snapshot().filter((state) => seesPanel(user.role, services.panelRoles.known(state.panelId))),
    });
  }

  // Its page is a hub's, reaching this server for a user of the hub
  get viaHub(): boolean {
    return this.user.provider === 'hub';
  }

  send(message: ServerMessage): void {
    if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  sendStreamStatus(id: number, state: StreamState, message: string): void {
    this.send({ type: 'stream.status', id, state, message });
  }

  sendFrame(id: number, frame: EncodedFrame): void {
    if (this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    const meta = frame.meta ? Buffer.from(JSON.stringify(frame.meta)) : Buffer.alloc(0);
    const header = Buffer.alloc(FRAME_HEADER_BYTES);
    header.writeUInt32BE(id, 0);
    header.writeUInt8(frame.format, 4);
    header.writeUInt16BE(Math.min(frame.width, 0xffff), 5);
    header.writeUInt16BE(Math.min(frame.height, 0xffff), 7);
    header.writeUInt16BE(meta.length, 9);
    this.ws.send(Buffer.concat([header, meta, frame.data]));
  }

  // Closes the connection, e.g. when its user signed out (code 4401) or got
  // another role (4403): the page connects again, or signs in
  end(code: number, reason: string): void {
    this.ws.close(code, reason);
  }

  // The connection closed
  close(): void {
    this.services.teleop.release(this.id);
    for (const end of this.subscriptions.values()) {
      end();
    }
    this.subscriptions.clear();
    this.consumers.clear();
    this.arms.clear();
    this.playbacks.clear();
    this.terminals.clear();
  }

  private reportError(message: string): void {
    const now = Date.now();
    if (message === this.lastError.message && now - this.lastError.at < ERROR_REPEAT_MS) {
      return;
    }
    this.lastError = { message, at: now };
    this.send({ type: 'error', message });
  }

  private onMessage(text: string): void {
    let message: ClientMessage;
    try {
      message = JSON.parse(text) as ClientMessage;
    } catch {
      this.reportError('Malformed message');
      return;
    }
    this.onActivity();
    const needed = requiredRole(message);
    if (!roleAtLeast(this.user.role, needed)) {
      this.refuse(message, notAllowedMessage(needed));
      return;
    }
    try {
      this.dispatch(message);
    } catch (e) {
      this.reportError(errorMessage(e));
    }
  }

  // Answers a message refused as its kind is answered: a request's result, a
  // stream's status, else an error
  private refuse(message: ClientMessage, reason: string): void {
    const { id } = message as { id?: unknown };
    if (message.type === 'service.action' && typeof id === 'number') {
      this.send({ type: 'service.result', id, error: reason });
    } else if (message.type === 'topic.publish' && typeof id === 'number') {
      // Its stream ends at once, failed
      this.send({ type: 'topic.published', id, count: 0, done: true, error: reason });
    } else if (ANSWERED.has(message.type) && typeof id === 'number') {
      this.answer(id, Promise.reject(new Error(reason)));
    } else if ((message.type.endsWith('.subscribe') || message.type === 'terminal.open') && typeof id === 'number') {
      this.sendStreamStatus(id, 'error', reason);
    } else {
      this.reportError(reason);
    }
  }

  private dispatch(message: ClientMessage): void {
    const { services } = this;
    switch (message.type) {
      case 'twist':
        services.teleop.command(this.id, {
          type: 'twist',
          topic: string(message.topic, 'topic'),
          stamped: message.stamped === true,
          frameId: typeof message.frameId === 'string' ? message.frameId : '',
          linear: { x: velocity(message.linear?.x), y: velocity(message.linear?.y) },
          angular: { z: velocity(message.angular?.z) },
        });
        return;

      case 'image.subscribe': {
        const id = subscriptionId(message.id);
        this.addConsumer(
          id,
          services.streams.image(this, id, {
            topic: string(message.topic, 'topic'),
            transport: TRANSPORTS.includes(message.transport) ? message.transport : 'auto',
            maxFps: number(message.maxFps, 0.1, 60, 10),
            quality: Math.round(number(message.quality, 1, 100, 75)),
            maxWidth: Math.round(number(message.maxWidth, 0, 8192, 0)),
          }),
        );
        return;
      }

      case 'grid.subscribe': {
        const id = subscriptionId(message.id);
        this.addConsumer(
          id,
          services.streams.grid(this, id, {
            topic: string(message.topic, 'topic'),
            style: GRID_STYLES.includes(message.style) ? message.style : 'map',
            maxFps: number(message.maxFps, 0.1, 30, 1),
          }),
        );
        return;
      }

      case 'tf.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.tf.watch(
            string(message.targetFrame, 'targetFrame'),
            string(message.sourceFrame, 'sourceFrame'),
            number(message.rate, 0.1, 50, 10),
            (result) => this.send({ type: 'tf', id, ...result }),
          ),
        );
        return;
      }

      case 'tf.frames': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        const fixedFrame = optionalString(message.fixedFrame);
        this.subscriptions.set(
          id,
          services.tf.watchFrames(fixedFrame, number(message.rate, 0.1, 30, 10), (result) =>
            this.send({ type: 'tf.frames', id, fixedFrame, ...result }),
          ),
        );
        return;
      }

      case 'points.subscribe': {
        const id = subscriptionId(message.id);
        if (message.kind !== 'scan' && message.kind !== 'cloud') {
          throw new Error('kind must be scan or cloud');
        }
        this.addConsumer(
          id,
          services.streams.points(this, id, {
            kind: message.kind,
            topic: string(message.topic, 'topic'),
            fixedFrame: optionalString(message.fixedFrame),
            maxPoints: Math.round(number(message.maxPoints, 1, MAX_POINTS, 20_000)),
            channel: oneOf(message.channel, POINTS_CHANNELS),
            maxFps: number(message.maxFps, 0.1, 30, 5),
          }),
        );
        return;
      }

      case 'octomap.subscribe': {
        const id = subscriptionId(message.id);
        this.addConsumer(
          id,
          services.streams.octomap(this, id, {
            topic: string(message.topic, 'topic'),
            maxDepth: Math.round(number(message.maxDepth, 1, 16, 16)),
            maxVoxels: Math.round(number(message.maxVoxels, 1, MAX_VOXELS, 200_000)),
            maxFps: number(message.maxFps, 0.1, 10, 1),
          }),
        );
        return;
      }

      case 'path.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.paths.watch(
            string(message.topic, 'topic'),
            (path) => this.send({ type: 'path', id, ...path }),
            message.poses === true,
          ),
        );
        return;
      }

      case 'overlay.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        if (message.kind !== 'scan' && message.kind !== 'footprint') {
          throw new Error('kind must be scan or footprint');
        }
        this.subscriptions.set(
          id,
          services.overlays.watch(message.kind, string(message.topic, 'topic'), string(message.frame, 'frame'), {
            onStatus: (state, text) => this.sendStreamStatus(id, state, text),
            onOverlay: (overlay) => this.send({ type: 'overlay', id, ...overlay }),
          }),
        );
        return;
      }

      case 'topic.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.topics.watch(string(message.topic, 'topic'), {
            minIntervalMs: 1000 / number(message.maxRate, 0.1, 100, 10),
            onStatus: (state, text) => this.sendStreamStatus(id, state, text),
            onMessage: (messageType, content) => this.send({ type: 'message', id, messageType, message: content }),
          }),
        );
        return;
      }

      case 'bt.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.behaviorTrees.watch(string(message.topic, 'topic'), optionalString(message.tree), {
            onStatus: (state, text) => this.sendStreamStatus(id, state, text),
            onTree: (tree) => this.send({ type: 'bt.tree', id, ...tree }),
            onUpdate: (update) => this.send({ type: 'bt', id, ...update }),
            onRecording: (recording) => this.send({ type: 'bt.recording', id, recording }),
          }),
        );
        return;
      }

      case 'bt.record':
        this.answer(
          message.id,
          Promise.resolve().then(() =>
            services.behaviorTrees.record(
              string(message.topic, 'topic'),
              message.path === null ? null : string(message.path, 'path'),
              checkRecordOptions(message.options),
            ),
          ),
        );
        return;

      case 'bt.playback': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        const playback = services.behaviorTrees.play(
          string(message.bag, 'bag'),
          optionalString(message.topic),
          optionalString(message.tree),
          {
            onStatus: (state, text) => this.sendStreamStatus(id, state, text),
            onTree: (tree) => this.send({ type: 'bt.tree', id, ...tree }),
            onUpdate: (update) => this.send({ type: 'bt', id, ...update }),
            onPlayback: (state) => this.send({ type: 'bt.playback.state', id, ...state }),
          },
        );
        this.playbacks.set(id, playback);
        this.subscriptions.set(id, () => playback.close());
        return;
      }

      case 'bt.playback.control':
        this.playbacks.get(subscriptionId(message.id))?.control({
          playing: typeof message.playing === 'boolean' ? message.playing : undefined,
          speed: typeof message.speed === 'number' ? message.speed : undefined,
          time: typeof message.time === 'number' ? message.time : undefined,
        });
        return;

      case 'bt.file.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        const libraries = Array.isArray(message.libraries) ? strings(message.libraries, 'libraries') : [];
        this.subscriptions.set(
          id,
          services.behaviorTreeFiles.watch(string(message.path, 'path'), libraries, {
            onFile: (file) => this.send({ type: 'bt.file', id, ...file }),
            onModels: (models) => this.send({ type: 'bt.models', id, ...models }),
          }),
        );
        return;
      }

      case 'bt.file.save':
        if (typeof message.text !== 'string') {
          throw new Error('text must be a string');
        }
        this.answer(
          message.id,
          services.behaviorTreeFiles.save(
            string(message.path, 'path'),
            message.text,
            typeof message.base === 'string' ? message.base : null,
            message.create === true,
          ),
        );
        return;

      case 'rosout.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.rosout.watch(string(message.topic, 'topic'), {
            onStatus: (state, text) => this.sendStreamStatus(id, state, text),
            onUpdate: (update) => this.send({ type: 'rosout', id, ...update }),
          }),
        );
        return;
      }

      case 'diagnostics.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.diagnostics.watch(string(message.topic, 'topic'), {
            onStatus: (state, text) => this.sendStreamStatus(id, state, text),
            onUpdate: (update) => this.send({ type: 'diagnostics', id, ...update }),
          }),
        );
        return;
      }

      case 'twistmux.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.twistMuxes.watch(string(message.node, 'node'), {
            onUpdate: (state) => this.send({ type: 'twistmux', id, ...state }),
          }),
        );
        return;
      }

      case 'twistmux.control':
        this.answer(
          message.id,
          Promise.resolve().then(() =>
            services.twistMuxes.control(string(message.node, 'node'), muxControl(message.control)),
          ),
        );
        return;

      case 'terminal.open': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        if (typeof message.terminal !== 'string' || !TERMINAL_NAME.test(message.terminal)) {
          throw new Error('Invalid terminal name');
        }
        const point = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
        const view = services.terminals.open(
          {
            terminal: message.terminal,
            command: optionalString(message.command),
            folder: optionalString(message.folder) || '~',
            cols: number(message.cols, 2, 1000, 80),
            rows: number(message.rows, 1, 500, 24),
            started: point(message.started),
            offset: point(message.offset),
            env: services.domainEnv,
          },
          {
            onOutput: (output) => this.send({ type: 'terminal.output', id, ...output }),
            onExit: (exit) => this.send({ type: 'terminal.exit', id, ...exit }),
            onStatus: (state, text) => this.sendStreamStatus(id, state, text),
          },
        );
        this.terminals.set(id, view);
        this.subscriptions.set(id, () => view.close());
        return;
      }

      case 'terminal.input':
        if (typeof message.data === 'string') {
          this.terminals.get(subscriptionId(message.id))?.input(message.data);
        }
        return;

      case 'terminal.resize':
        this.terminals
          .get(subscriptionId(message.id))
          ?.resize(number(message.cols, 2, 1000, 80), number(message.rows, 1, 500, 24));
        return;

      case 'terminal.ack':
        if (typeof message.started === 'number' && typeof message.offset === 'number') {
          this.terminals.get(subscriptionId(message.id))?.ack(message.started, message.offset);
        }
        return;

      case 'terminal.restart':
        this.terminals.get(subscriptionId(message.id))?.restart();
        return;

      case 'network.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.networking.watch(
            (state) =>
              this.send({
                type: 'network',
                id,
                ...state,
                via: deviceOfAddress(state.devices, this.localAddress),
                canChange: roleAtLeast(this.user.role, 'admin'),
              }),
            message.scan !== false,
          ),
        );
        return;
      }

      case 'network.action':
        this.answer(
          message.id,
          Promise.resolve(message.request).then((request) => services.networking.act(checkRequest(request))),
        );
        return;

      case 'arm.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        const watcher = services.arm.watch(
          {
            controllers: strings(message.controllers, 'controllers'),
            jointStatesTopic: string(message.jointStatesTopic, 'jointStatesTopic'),
            descriptionTopic: optionalString(message.descriptionTopic),
            calibrationTopic: optionalString(message.calibrationTopic),
          },
          (update) => this.send({ type: 'arm', id, ...update }),
        );
        this.arms.set(id, watcher);
        this.subscriptions.set(id, () => watcher.dispose());
        return;
      }

      case 'arm.jog': {
        const watcher = this.arms.get(subscriptionId(message.id));
        if (!watcher) {
          throw new Error('Jog of an unknown arm subscription');
        }
        const joints: Record<string, number> = {};
        for (const [name, speed] of Object.entries(message.joints ?? {})) {
          joints[name] = number(speed, -MAX_JOINT_SPEED, MAX_JOINT_SPEED, 0);
        }
        const axis = (value: unknown) => number(value, -MAX_CARTESIAN_SPEED, MAX_CARTESIAN_SPEED, 0);
        watcher.input({
          joints,
          cartesian: { x: axis(message.cartesian?.x), y: axis(message.cartesian?.y), z: axis(message.cartesian?.z) },
          ik: {
            group: optionalString(message.ik?.group),
            link: optionalString(message.ik?.link),
            frameId: optionalString(message.ik?.frameId),
          },
        });
        return;
      }

      case 'ros.publish':
        services.ros.publish(string(message.topic, 'topic'), string(message.messageType, 'messageType'), message.message);
        return;

      case 'ros.call':
        this.answer(
          message.id,
          // Its errors, a request the definition refuses, as its answer
          Promise.resolve().then(() =>
            services.ros.call(
              string(message.service, 'service'),
              string(message.serviceType, 'serviceType'),
              message.request,
              number(message.timeoutMs, 1, 60_000, 5000),
              message.checked === true,
            ),
          ),
        );
        return;

      case 'graph.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.graph.watch((graph) => this.send({ type: 'graph', id, graph })),
        );
        return;
      }

      case 'topic.info.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.graph.watchTopic(string(message.topic, 'topic'), (details) =>
            this.send({ type: 'topic.info', id, ...details }),
          ),
        );
        return;
      }

      case 'topic.monitor': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        const echo = message.echo;
        this.subscriptions.set(
          id,
          services.topicMonitors.watch(string(message.topic, 'topic'), {
            window: number(message.window, 2, MAX_WINDOW, 100),
            echo:
              echo && typeof echo === 'object'
                ? { field: optionalString(echo.field), truncate: number(echo.truncate, 1, MAX_TRUNCATE, 128) }
                : null,
            samples: message.samples === undefined ? null : strings(message.samples, 'samples'),
            onStatus: (state, text) => this.sendStreamStatus(id, state, text),
            onStats: (stats) => this.send({ type: 'topic.stats', id, stats }),
            onEcho: (update) => this.send({ type: 'topic.echo', id, ...update }),
            onSamples: (samples) => this.send({ type: 'topic.samples', id, ...samples }),
          }),
        );
        return;
      }

      case 'topic.publish': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        const qos = message.qos ?? {};
        this.subscriptions.set(
          id,
          services.publishing.publish(
            {
              topic: string(message.topic, 'topic'),
              messageType: string(message.messageType, 'messageType'),
              message: message.message,
              rate: number(message.rate, 0, 1000, 0),
              times: Math.round(number(message.times, 0, 1e9, 0)),
              qos: {
                reliability: oneOf(qos.reliability, ['auto', 'reliable', 'best_effort'] as const),
                durability: oneOf(qos.durability, ['auto', 'volatile', 'transient_local'] as const),
                depth: Math.round(number(qos.depth, 1, 1000, 10)),
              },
            },
            (state) => this.send({ type: 'topic.published', id, ...state }),
          ),
        );
        return;
      }

      case 'interface.get':
        this.answer(
          message.id,
          Promise.resolve().then(() => services.interfaces.info(string(message.interfaceType, 'interfaceType'))),
        );
        return;

      case 'params.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.parameters.watch(string(message.node, 'node'), {
            onStatus: (state, text) => this.sendStreamStatus(id, state, text),
            onUpdate: (update) => this.send({ type: 'params', id, ...update }),
          }),
        );
        return;
      }

      case 'params.set':
        this.answer(
          message.id,
          Promise.resolve().then(() => {
            if (!Array.isArray(message.parameters)) {
              throw new Error('parameters must be a list');
            }
            return services.parameters.set(
              string(message.node, 'node'),
              message.parameters.map((p) => ({ name: string(p?.name, 'name'), value: p.value })),
              message.atomically === true,
            );
          }),
        );
        return;

      case 'params.dump':
        this.answer(message.id, Promise.resolve().then(() => services.parameters.dump(string(message.node, 'node'))));
        return;

      case 'params.load':
        this.answer(
          message.id,
          Promise.resolve().then(() => {
            if (typeof message.yaml !== 'string') {
              throw new Error('yaml must be a string');
            }
            return services.parameters.load(string(message.node, 'node'), message.yaml);
          }),
        );
        return;

      case 'bags.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.rosbags.watch(optionalString(message.folder) || '~', (update) => this.send({ type: 'bags', id, ...update })),
        );
        return;
      }

      case 'bags.action':
        this.answer(
          message.id,
          Promise.resolve().then(() => services.rosbags.act(checkBagsRequest(message.request), roleAtLeast(this.user.role, 'admin'))),
        );
        return;

      case 'robots.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        const robots = services.robots;
        if (!robots) {
          this.sendStreamStatus(id, 'error', 'This server reaches no robots: it is not a hub (tassello --hub)');
          return;
        }
        const send = () =>
          this.send({
            type: 'robots',
            id,
            robots: robots.robotsFor(this.user.role),
            statuses: robots.statusesFor(this.user.role),
          });
        send();
        this.subscriptions.set(id, robots.onChange(send));
        return;
      }

      case 'system.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.system.watch((update) => this.send({ type: 'system', id, ...update })),
        );
        return;
      }

      case 'action.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        try {
          this.subscriptions.set(
            id,
            services.actions.watch(string(message.action, 'action'), string(message.actionType, 'actionType'), {
              onStatus: (state, text) => this.sendStreamStatus(id, state, text),
              onGoals: (goals) => this.send({ type: 'action.goals', id, goals }),
            }),
          );
        } catch (e) {
          this.sendStreamStatus(id, 'error', errorMessage(e));
        }
        return;
      }

      case 'action.send':
        this.answer(
          message.id,
          Promise.resolve().then(() =>
            services.actions.send(string(message.action, 'action'), string(message.actionType, 'actionType'), message.goal),
          ),
        );
        return;

      case 'action.cancel':
        this.answer(
          message.id,
          Promise.resolve().then(() =>
            services.actions.cancel(
              string(message.action, 'action'),
              string(message.actionType, 'actionType'),
              message.goal === null ? null : string(message.goal, 'goal'),
            ),
          ),
        );
        return;

      case 'plugin.request':
        this.answer(
          message.id,
          services.plugins.request(string(message.plugin, 'plugin'), string(message.method, 'method'), message.params, this),
        );
        return;

      case 'plugin.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        const plugin = string(message.plugin, 'plugin');
        const stream = string(message.stream, 'stream');
        let close: () => void;
        try {
          close = services.plugins.open(plugin, stream, message.params, (data) => this.send({ type: 'plugin.data', id, data }), this);
        } catch (e) {
          this.sendStreamStatus(id, 'error', errorMessage(e));
          return;
        }
        this.subscriptions.set(id, () => {
          try {
            close();
          } catch (e) {
            this.reportError(`${plugin}'s stream ${stream} did not close: ${errorMessage(e)}`);
          }
        });
        return;
      }

      case 'unsubscribe':
        this.unsubscribe(message.id);
        return;

      case 'frame.ack': {
        const consumer = this.consumers.get(message.id);
        if (consumer) {
          services.streams.ack(consumer);
        }
        return;
      }

      case 'pose': {
        const [x, y, yaw] = [message.x, message.y, message.yaw];
        if (![x, y, yaw].every((v) => typeof v === 'number' && Number.isFinite(v))) {
          throw new Error('A pose needs finite x, y and yaw');
        }
        services.poses.publish({
          type: 'pose',
          topic: string(message.topic, 'topic'),
          covariance: message.covariance === true,
          frameId: string(message.frameId, 'frameId'),
          x,
          y,
          yaw,
        });
        return;
      }

      case 'services.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.systemd.watch(string(message.pattern, 'pattern'), (update) =>
            this.send({ type: 'services', id, ...update }),
          ),
        );
        return;
      }

      case 'service.action': {
        const { id } = message;
        services.systemd.act(string(message.unit, 'unit'), message.scope, message.verb).then(
          () => this.send({ type: 'service.result', id, error: null }),
          (e: unknown) => this.send({ type: 'service.result', id, error: errorMessage(e) }),
        );
        return;
      }

      case 'logs.subscribe': {
        const id = subscriptionId(message.id);
        this.unsubscribe(id);
        this.subscriptions.set(
          id,
          services.systemd.logs(string(message.unit, 'unit'), message.scope, (text, reset) =>
            this.send({ type: 'logs', id, text, reset }),
          ),
        );
        return;
      }

      case 'command.run':
      case 'command.stop': {
        const panelId = string(message.panelId, 'panelId');
        const widgetId = string(message.widgetId, 'widgetId');
        const robot = optionalString(message.robot) || null;
        const run = message.type === 'command.run';
        services.panelRoles
          .of(panelId)
          .then(async (minRole) => {
            // A panel they do not see: as if it had no such widget
            if (!seesPanel(this.user.role, minRole)) {
              throw new Error(`Panel "${panelId}" has no widget "${widgetId}" running a command: is it saved?`);
            }
            if (run) {
              await services.commands.run(panelId, widgetId, robot, this.user);
            } else {
              services.commands.stop(panelId, widgetId, robot ?? undefined);
            }
          })
          .catch((e: unknown) => this.reportError(errorMessage(e)));
        return;
      }

      default:
        throw new Error(`Unknown message type "${(message as { type?: unknown }).type}"`);
    }
  }

  // The result of the request id, once known: what it resolves with, or why
  // it failed
  private answer(id: unknown, result: Promise<unknown>): void {
    const requestId = subscriptionId(id);
    result.then(
      (value) => this.send({ type: 'result', id: requestId, ok: true, value: value === undefined ? null : toJson(value) }),
      (e: unknown) => this.send({ type: 'result', id: requestId, ok: false, error: errorMessage(e) }),
    );
  }

  private addConsumer(id: number, consumer: Consumer): void {
    this.unsubscribe(id);
    this.consumers.set(id, consumer);
    this.subscriptions.set(id, () => this.services.streams.unsubscribe(consumer));
  }

  private unsubscribe(id: number): void {
    this.subscriptions.get(id)?.();
    this.subscriptions.delete(id);
    this.consumers.delete(id);
    this.arms.delete(id);
    this.playbacks.delete(id);
    this.terminals.delete(id);
  }
}
