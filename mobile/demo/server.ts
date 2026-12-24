// What the demo robot answers its widgets, as a Tassello's server would
// (src/shared/protocol.ts): the topics of a small robot that moves, and a REST
// API that knows its panels

import type { AuthStatus, AuthUser } from '../../src/shared/auth.ts';
import type { MobileAnswer } from '../../src/shared/mobile.ts';
import { packPoints } from '../../src/shared/points.ts';
import {
  FRAME_HEADER_BYTES,
  OVERLAY_RATE,
  POINTS_FORMAT,
  PROTOCOL_VERSION,
  type ClientMessage,
  type GridInfo,
  type PointsInfo,
  type Pose3D,
  type RunState,
  type ServerMessage,
  type TfFrame,
} from '../../src/shared/protocol.ts';
import { transformPoint, yawOf, type Transform } from '../../src/server/transforms.ts';
import { PICTURE, picture } from './camera.ts';
import { framesOf, LIDAR, lookup, URDF } from './description.ts';
import { batteryVolts, Diagnostics, DISKS, Log, sampleAt, SYSTEM, trendUntil } from './health.ts';
import { PANELS } from './panels.ts';
import { png } from './png.ts';
import { RADIUS, Robot } from './robot.ts';
import { BOXES, clearance, DOCK, HEIGHT, WIDTH, type Pose } from './world.ts';

const STEP_MS = 50;
const PNG = 1;
// What a stream sends takes at most one part in these of the time
const SHARE = 5;
const RESOLUTION = 0.05;
const RAYS = 360;
const LIDAR_RANGE = 12;
const TOUR: Pose[] = [
  { x: 6.6, y: 2.6, yaw: 0 },
  { x: 11, y: 2.6, yaw: -1.57 },
  { x: 11.6, y: 6.4, yaw: 1.57 },
  { x: 5, y: 7.8, yaw: 3.14 },
];

const USER: AuthUser = { username: 'visitor', displayName: 'Visitor', role: 'operator', provider: 'local' };
const SESSION: AuthStatus = {
  enabled: true,
  user: USER,
  anonymous: false,
  mustChangePassword: false,
  hostname: SYSTEM.hostname,
  minPasswordLength: 8,
  hub: false,
};

const header = (frame: string) => {
  const now = Date.now();
  return { stamp: { sec: Math.floor(now / 1000), nanosec: (now % 1000) * 1e6 }, frame_id: frame };
};
const turned = (yaw: number) => ({ x: 0, y: 0, z: Math.sin(yaw / 2), w: Math.cos(yaw / 2) });
const seven = ({ translation: t, rotation: r }: Transform): Pose3D => [t.x, t.y, t.z, r.x, r.y, r.z, r.w];

// Subscribed to: what is sent each period, while it is
interface Stream {
  period: number;
  next: number;
  // false: not again until the page has seen it (frame.ack)
  seen: boolean;
  send: () => void;
}

export class DemoRobot {
  readonly robot = new Robot();
  private readonly log = new Log();
  private readonly diagnostics = new Diagnostics();
  private readonly connections = new Set<Connection>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private stepped = 0;
  private goal: Pose | null = null;
  // By widget: its button's run
  private readonly runs = new Map<string, { state: RunState; ends: () => void }>();
  private going: ((arrived: boolean) => void) | null = null;
  private wasBlocked = false;
  private sight: { from: string; file: Uint8Array } | null = null;

  constructor() {
    this.diagnostics.update(this.robot, Date.now());
    this.robot.onArrived = (arrived) => {
      this.log.add('navigator', arrived ? 'Goal reached' : 'Goal cancelled');
      const { going } = this;
      this.going = null;
      going?.(arrived);
    };
  }

  // path: /api/...
  answer(method: string, path: string): MobileAnswer {
    const json = (body: unknown, status = 200) => ({ status, body: JSON.stringify(body) });
    const [name] = path.split('?');
    if (method === 'GET') {
      const panel = PANELS.find(({ id }) => name === `/api/panels/${id}`);
      if (panel) {
        return json(panel);
      }
      switch (name) {
        case '/api/auth/session':
          return json(SESSION);
        case '/api/panels':
          return json(PANELS.map(({ id, name: title, minRole }) => ({ id, name: title, minRole })));
        case '/api/robots':
        case '/api/plugins':
          return json([]);
        case '/api/fs/disks':
          return json(DISKS);
      }
    }
    return json({ error: 'The demo robot has none' }, 404);
  }

  open(say: (message: string | ArrayBuffer) => void): Connection {
    const connection = new Connection(this, say);
    this.connections.add(connection);
    connection.say({
      type: 'hello',
      clientId: `demo-${Date.now()}`,
      hostname: SYSTEM.hostname,
      time: Date.now(),
      user: USER,
      domainId: 0,
      serverDomainId: 0,
      protocol: PROTOCOL_VERSION,
    });
    connection.say({ type: 'commands', states: [...this.runs].map(([key, { state }]) => this.commandState(key, state)) });
    this.stepped = Date.now();
    this.timer ??= setInterval(() => this.step(), STEP_MS);
    return connection;
  }

  close(connection: Connection): void {
    this.connections.delete(connection);
    if (this.connections.size === 0 && this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  step(now = Date.now()): void {
    const { robot, log } = this;
    // Not what went by while the phone slept
    for (let left = Math.min((now - this.stepped) / 1000, 0.5); left > 1e-6; left -= STEP_MS / 1000) {
      robot.step(Math.min(left, STEP_MS / 1000));
    }
    this.stepped = now;
    if (robot.blocked && !this.wasBlocked) {
      log.warn('base_driver', 'Stopped: against something');
    }
    this.wasBlocked = robot.blocked;
    for (const connection of this.connections) {
      connection.step(now);
    }
  }

  go(goal: Pose, then: ((arrived: boolean) => void) | null = null): boolean {
    this.robot.stop();
    const found = this.robot.go(goal);
    if (found) {
      this.goal = goal;
      this.going = then;
      this.log.add('navigator', `Going to (${goal.x.toFixed(2)}, ${goal.y.toFixed(2)})`);
    } else {
      this.log.warn('navigator', `No way to (${goal.x.toFixed(2)}, ${goal.y.toFixed(2)})`);
    }
    return found;
  }

  // Of a button: its command is the name of what the robot does
  run(panelId: string, widgetId: string): void {
    const key = `${panelId}/${widgetId}`;
    const command = PANELS.find(({ id }) => id === panelId)?.widgets.find(({ id }) => id === widgetId)?.config.command;
    if (this.runs.get(key)?.state.running) {
      return;
    }
    const state: RunState = { running: true, startedAt: Date.now(), finishedAt: null, exitCode: null, signal: null, error: null, output: '' };
    const say = (text: string) => {
      state.output += `${text}\n`;
      this.tellAll({ type: 'command', state: this.commandState(key, state) });
    };
    const end = (code: number | null) => {
      if (state.running) {
        Object.assign(state, { running: false, finishedAt: Date.now(), exitCode: code, signal: code === null ? 'SIGINT' : null });
        this.tellAll({ type: 'command', state: this.commandState(key, state) });
      }
    };
    this.runs.set(key, { state, ends: () => (end(null), this.robot.stop()) });
    const places = command === 'tour' ? [...TOUR, DOCK] : [DOCK];
    const next = (i: number) => {
      if (i === places.length) {
        return end(0);
      }
      say(places[i] === DOCK ? 'To the dock' : `To room ${i + 1} of ${TOUR.length}`);
      if (!this.go(places[i], (arrived) => (arrived ? next(i + 1) : (say('Stopped on the way'), end(1))))) {
        say('No way there');
        end(1);
      }
    };
    next(0);
  }

  stopRun(panelId: string, widgetId: string): void {
    this.runs.get(`${panelId}/${widgetId}`)?.ends();
  }

  private commandState(key: string, state: RunState) {
    const [panelId, widgetId] = key.split('/');
    return { ...state, panelId, widgetId };
  }

  private tellAll(message: ServerMessage): void {
    this.connections.forEach((connection) => connection.say(message));
  }

  // The latest of a topic; null: it has none
  message(topic: string): { type: string; message: unknown } | null {
    const { robot } = this;
    const { pose, linear } = robot;
    // No less than a wheel's sensor tells
    const angular = Math.round(robot.angular * 1e4) / 1e4;
    const twist = { linear: { x: linear, y: 0, z: 0 }, angular: { x: 0, y: 0, z: angular } };
    const poseOf = ({ x, y, yaw }: Pose) => ({ position: { x, y, z: 0 }, orientation: turned(yaw) });
    switch (topic.replace(/^\//, '')) {
      case 'cmd_vel':
        return { type: 'geometry_msgs/msg/Twist', message: twist };
      case 'odom':
        return {
          type: 'nav_msgs/msg/Odometry',
          message: { header: header('odom'), child_frame_id: 'base_footprint', pose: { pose: poseOf(pose) }, twist: { twist } },
        };
      case 'robot_description':
        return { type: 'std_msgs/msg/String', message: { data: URDF } };
      case 'joint_states':
        return {
          type: 'sensor_msgs/msg/JointState',
          message: { header: header(''), name: ['wheel_left_joint', 'wheel_right_joint'], position: robot.wheels, velocity: [], effort: [] },
        };
      case 'battery_state':
        return { type: 'sensor_msgs/msg/BatteryState', message: { header: header(''), voltage: batteryVolts(robot), percentage: robot.battery } };
      case 'goal_pose':
        return this.goal && { type: 'geometry_msgs/msg/PoseStamped', message: { header: header('map'), pose: poseOf(this.goal) } };
      default:
        return null;
    }
  }

  // By the camera: the same picture while it stands
  private seen(): Uint8Array {
    const { x, y, yaw } = this.robot.pose;
    const from = `${x} ${y} ${yaw}`;
    if (this.sight?.from !== from) {
      this.sight = { from, file: picture(this.robot.pose) };
    }
    return this.sight.file;
  }

  // The lidar's points, in its frame
  scan(): number[] {
    const { pose } = this.robot;
    const x = pose.x + LIDAR.x * Math.cos(pose.yaw);
    const y = pose.y + LIDAR.x * Math.sin(pose.yaw);
    const points: number[] = [];
    for (let i = 0; i < RAYS; i++) {
      const angle = (i / RAYS) * 2 * Math.PI;
      const range = clearance(x, y, pose.yaw + angle, LIDAR.z, LIDAR_RANGE);
      if (range < LIDAR_RANGE) {
        // As a real one, a little off
        const measured = range + (Math.random() - 0.5) * 0.02;
        points.push(measured * Math.cos(angle), measured * Math.sin(angle));
      }
    }
    return points;
  }

  plan(): number[] {
    const { goal, way, pose } = this.robot;
    return goal ? [pose, ...way].flatMap(({ x, y }) => [x, y]) : [];
  }

  receive(message: ClientMessage, from: Connection): void {
    const { robot, log, diagnostics } = this;
    switch (message.type) {
      case 'twist':
        robot.drive(message.linear.x, message.angular.z);
        return;
      case 'pose':
        if (!message.covariance) {
          this.go({ x: message.x, y: message.y, yaw: message.yaw });
        }
        return;
      case 'command.run':
        this.run(message.panelId, message.widgetId);
        return;
      case 'command.stop':
        this.stopRun(message.panelId, message.widgetId);
        return;
      case 'unsubscribe':
        from.streams.delete(message.id);
        return;
      case 'frame.ack': {
        const stream = from.streams.get(message.id);
        if (stream) {
          stream.seen = true;
        }
        return;
      }
      case 'image.subscribe':
        from.status(message.id, 'streaming');
        from.frames(message.id, message.maxFps, () => {
          from.frame(message.id, PNG, PICTURE.width, PICTURE.height, { frameId: 'camera' }, this.seen());
        });
        return;
      case 'grid.subscribe': {
        if (!message.topic.endsWith('map')) {
          from.status(message.id, 'waiting', `Waiting for ${message.topic}`);
          return;
        }
        const { info, file } = (MAP ??= drawMap());
        from.status(message.id, 'streaming');
        from.once(message.id, () => from.frame(message.id, PNG, info.width, info.height, info, file));
        return;
      }
      case 'points.subscribe':
        from.status(message.id, 'streaming');
        from.frames(message.id, message.maxFps, () => {
          const flat = this.scan();
          const count = flat.length / 2;
          const positions = new Float32Array(count * 3);
          for (let i = 0; i < count; i++) {
            positions[i * 3] = flat[i * 2];
            positions[i * 3 + 1] = flat[i * 2 + 1];
          }
          const pose = message.fixedFrame ? lookup(robot, message.fixedFrame, 'lidar') : null;
          const { data, layout } = packPoints(positions, count, null);
          const info: PointsInfo = {
            ...layout,
            frameId: 'lidar',
            pose: pose && seven(pose),
            error: pose ? null : `No frame ${message.fixedFrame}`,
            source: count,
          };
          from.frame(message.id, POINTS_FORMAT, 0, 0, info, data);
        });
        return;
      case 'tf.subscribe':
        from.every(message.id, message.rate, () => {
          const transform = lookup(robot, message.targetFrame, message.sourceFrame);
          from.say({
            type: 'tf',
            id: message.id,
            transform: transform && { x: transform.translation.x, y: transform.translation.y, yaw: yawOf(transform.rotation) },
            error: transform ? null : `No transform from ${message.sourceFrame} to ${message.targetFrame}`,
            ageMs: 10,
          });
        });
        return;
      case 'tf.frames':
        from.every(message.id, message.rate, () => {
          const frames = [...framesOf(robot)].map(([name, { parent, fixed }]): TfFrame => {
            const pose = message.fixedFrame ? lookup(robot, message.fixedFrame, name) : null;
            return { name, parent, pose: pose && seven(pose), ageMs: fixed ? null : 10 };
          });
          from.say({ type: 'tf.frames', id: message.id, fixedFrame: message.fixedFrame, frames, error: null });
        });
        return;
      case 'path.subscribe': {
        let last = '';
        from.every(message.id, 4, () => {
          const points = this.plan();
          const now = JSON.stringify(points);
          if (now !== last) {
            last = now;
            const poses = message.poses ? points.flatMap((_, i) => (i % 2 ? [] : [points[i], points[i + 1], 0, 0, 0, 0, 1])) : undefined;
            from.say({ type: 'path', id: message.id, frameId: 'map', points: poses ? [] : points, poses });
          }
        });
        return;
      }
      case 'overlay.subscribe':
        from.status(message.id, 'streaming');
        from.every(message.id, OVERLAY_RATE, () => {
          const scan = message.kind === 'scan';
          const placed = lookup(robot, message.frame, scan ? 'lidar' : 'base_footprint');
          const flat = scan ? this.scan() : FOOTPRINT;
          const points: number[] = [];
          for (let i = 0; placed && i < flat.length; i += 2) {
            const { x, y } = transformPoint(placed, { x: flat[i], y: flat[i + 1], z: 0 });
            points.push(Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000);
          }
          from.say({ type: 'overlay', id: message.id, points, error: placed ? null : `No frame ${message.frame}` });
        });
        return;
      case 'topic.subscribe': {
        if (!this.message(message.topic) && message.topic !== '/goal_pose') {
          from.status(message.id, 'waiting', `Waiting for ${message.topic}`);
          return;
        }
        from.status(message.id, 'streaming');
        const latched = message.topic.endsWith('robot_description');
        const send = () => {
          const latest = this.message(message.topic);
          if (latest) {
            from.say({ type: 'message', id: message.id, messageType: latest.type, message: latest.message });
          }
        };
        if (latched) {
          from.once(message.id, send);
        } else {
          from.every(message.id, Math.min(message.maxRate, 20), send);
        }
        return;
      }
      case 'topic.monitor': {
        const paths = (message.samples ?? []).map((field) => field.split('.'));
        from.status(message.id, 'streaming');
        from.every(message.id, 10, () => {
          const latest = this.message(message.topic)?.message;
          const values = paths.map((path) => {
            const value = path.reduce<unknown>((object, key) => (object as Record<string, unknown> | undefined)?.[key], latest);
            return [typeof value === 'number' ? value : null];
          });
          from.say({ type: 'topic.samples', id: message.id, at: [Date.now()], values });
        });
        return;
      }
      case 'rosout.subscribe': {
        let sent = 0;
        from.status(message.id, 'streaming');
        from.every(message.id, 4, () => {
          if (sent === 0 || log.entries.length > sent) {
            const entries = log.entries.slice(sent);
            from.say({ type: 'rosout', id: message.id, reset: sent === 0, started: log.started, entries, skipped: 0, nodes: sent === 0 ? Log.NODES : null });
            sent = log.entries.length;
          }
        });
        return;
      }
      case 'diagnostics.subscribe': {
        const { started } = diagnostics;
        diagnostics.update(robot, Date.now());
        from.status(message.id, 'streaming');
        from.say({ type: 'diagnostics', id: message.id, reset: true, started, statuses: diagnostics.entries, changes: diagnostics.changes });
        from.every(message.id, 1, () => {
          from.say({ type: 'diagnostics', id: message.id, reset: false, started, ...diagnostics.update(robot, Date.now()) });
        });
        return;
      }
      case 'system.subscribe':
        from.say({ type: 'system', id: message.id, info: SYSTEM, space: DISKS, history: trendUntil(Date.now()) });
        from.every(message.id, 1, () => from.say({ type: 'system', id: message.id, sample: sampleAt(Date.now()) }));
        return;
    }
  }
}

const FOOTPRINT = Array.from({ length: 24 }, (_, i) => (i / 24) * 2 * Math.PI).flatMap((angle) => [RADIUS * Math.cos(angle), RADIUS * Math.sin(angle)]);

let MAP: { info: GridInfo; file: Uint8Array } | null = null;

// As it was seen when it was mapped: around each room and thing, not in them
function drawMap(): { info: GridInfo; file: Uint8Array } {
  const width = Math.round(WIDTH / RESOLUTION);
  const height = Math.round(HEIGHT / RESOLUTION);
  const pixels = new Uint8Array(width * height * 2);
  for (let i = 0; i < width * height; i++) {
    const x = ((i % width) + 0.5) * RESOLUTION;
    const y = (Math.floor(i / width) + 0.5) * RESOLUTION;
    const occupied = BOXES.some((box) => x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h);
    pixels[i * 2] = occupied ? 28 : 242;
    pixels[i * 2 + 1] = 255;
  }
  const info = {
    frameId: 'map',
    width,
    height,
    resolution: RESOLUTION,
    originX: 0,
    originY: 0,
    originYaw: 0,
    known: { x: 0, y: 0, width, height },
  };
  return { info, file: png(width, height, pixels, null) };
}

export class Connection {
  readonly streams = new Map<number, Stream>();
  private readonly demo: DemoRobot;
  private readonly tell: (message: string | ArrayBuffer) => void;

  constructor(demo: DemoRobot, tell: (message: string | ArrayBuffer) => void) {
    this.demo = demo;
    this.tell = tell;
  }

  // From the widgets
  receive(text: string): void {
    this.demo.receive(JSON.parse(text) as ClientMessage, this);
  }

  close(): void {
    this.streams.clear();
    this.demo.close(this);
  }

  say(message: ServerMessage): void {
    this.tell(JSON.stringify(message));
  }

  status(id: number, state: 'waiting' | 'streaming', message = ''): void {
    this.say({ type: 'stream.status', id, state, message });
  }

  every(id: number, rate: number, send: () => void): void {
    this.streams.set(id, { period: 1000 / rate, next: 0, seen: true, send });
  }

  // One at a time, the next once it was seen
  frames(id: number, rate: number, send: () => void): void {
    this.every(id, rate, () => {
      this.streams.get(id)!.seen = false;
      send();
    });
  }

  once(id: number, send: () => void): void {
    this.every(id, 1, () => {
      this.streams.get(id)!.next = Infinity;
      send();
    });
  }

  step(now: number): void {
    for (const stream of [...this.streams.values()]) {
      if (stream.seen && now >= stream.next) {
        // At its rate, whatever the steps' own
        stream.next = Math.max(stream.next + stream.period, now - STEP_MS + 1);
        const began = performance.now();
        stream.send();
        // Less often on a slow phone, whose time is the widgets' too: pictures
        // must not hold up the joystick
        stream.next = Math.max(stream.next, now + (performance.now() - began) * SHARE);
      }
    }
  }

  frame(id: number, format: number, width: number, height: number, info: object, data: Uint8Array): void {
    const meta = new TextEncoder().encode(JSON.stringify(info));
    const bytes = new Uint8Array(FRAME_HEADER_BYTES + meta.length + data.length);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, id);
    view.setUint8(4, format);
    view.setUint16(5, width);
    view.setUint16(7, height);
    view.setUint16(9, meta.length);
    bytes.set(meta, FRAME_HEADER_BYTES);
    bytes.set(data, FRAME_HEADER_BYTES + meta.length);
    this.tell(bytes.buffer);
  }
}
