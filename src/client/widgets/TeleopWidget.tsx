// Drives the robot with velocity commands (Twist or TwistStamped). One pad
// (forward x, rotation z), or two in omnidirectional mode (forward x and
// sideways y, rotation z). Streams at the configured rate while a pad is
// held, then one zero; see the server's watchdog in src/server/teleop.ts.
// On rails (its toggle), one axis at a time, as on a track: the one first
// pushed, until the pads are released. Going forward does not turn, turning
// does not move.

import { useCallback, useEffect, useRef, useState } from 'react';

import type { Connection } from '../connection.ts';
import { GamepadIcon, RailIcon } from '../icons.tsx';
import { useConnection, useConnectionStatus } from '../target.tsx';
import { Joystick } from './Joystick.tsx';
import { defineWidget, type WidgetProps } from './types.ts';

interface TeleopConfig {
  topic: string;
  omnidirectional: boolean;
  stamped: boolean;
  frameId: string;
  maxLinear: number;
  maxAngular: number;
  rate: number;
  rail: boolean;
}

// Normalized -1..1: x forward, y to the left, z counterclockwise
interface Axes {
  x: number;
  y: number;
  z: number;
}

const STOPPED: Axes = { x: 0, y: 0, z: 0 };

function isStopped(axes: Axes): boolean {
  return axes.x === 0 && axes.y === 0 && axes.z === 0;
}

function send(connection: Connection, config: TeleopConfig, axes: Axes): void {
  connection.send({
    type: 'twist',
    topic: config.topic,
    stamped: config.stamped,
    frameId: config.frameId,
    linear: { x: axes.x * config.maxLinear, y: axes.y * config.maxLinear },
    angular: { z: axes.z * config.maxAngular },
  });
}

function TeleopWidget({ config, editing }: WidgetProps<TeleopConfig>) {
  const connection = useConnection();
  const online = useConnectionStatus() === 'open';
  const [axes, setAxes] = useState<Axes>(STOPPED);
  const axesRef = useRef<Axes>(STOPPED);
  const configRef = useRef(config);
  configRef.current = config;
  const moving = useRef(false);
  // Starts as configured; the operator's choice lasts as long as the page
  const [rail, setRail] = useState(config.rail);
  const railRef = useRef(rail);
  railRef.current = rail;
  useEffect(() => setRail(config.rail), [config.rail]);

  const update = useCallback((change: Partial<Axes>) => {
    const current = axesRef.current;
    const next = { ...current, ...change };
    // On rails, a pad does not join the one already moving the robot (each
    // pad keeps to one axis of its own: see Joystick)
    if (railRef.current && (next.x !== 0 || next.y !== 0) && next.z !== 0) {
      if (current.z !== 0) {
        next.x = 0;
        next.y = 0;
      } else {
        next.z = 0;
      }
    }
    axesRef.current = next;
    setAxes(next);
    // Starting and stopping go out at once, the rest at the rate
    if (!isStopped(next) && !moving.current) {
      moving.current = true;
      send(connection, configRef.current, next);
    } else if (isStopped(next) && moving.current) {
      moving.current = false;
      send(connection, configRef.current, STOPPED);
    }
  }, [connection]);

  useEffect(() => {
    const timer = setInterval(
      () => moving.current && send(connection, configRef.current, axesRef.current),
      1000 / Math.min(50, Math.max(1, config.rate)),
    );
    return () => clearInterval(timer);
  }, [connection, config.rate]);

  // Stops the robot on the old topic when it changes while driving, or when
  // the widget goes away
  const { topic, stamped } = config;
  useEffect(
    () => () => {
      if (moving.current) {
        moving.current = false;
        send(connection, { ...configRef.current, topic, stamped }, STOPPED);
      }
    },
    [connection, topic, stamped],
  );

  const disabled = editing || !online;
  const { maxLinear, maxAngular } = config;
  // On rails, the pad that is not driving waits for the other
  const translating = axes.x !== 0 || axes.y !== 0;
  const railTitle = rail
    ? 'On rails: one axis at a time. Click to move freely'
    : 'Lock to one axis at a time, as on rails';
  return (
    <div className="teleop">
      <button
        type="button"
        className="overlay-button teleop-rail"
        aria-pressed={rail}
        title={railTitle}
        aria-label="On rails"
        disabled={editing}
        onClick={() => setRail((on) => !on)}
      >
        <RailIcon width={17} height={17} />
      </button>
      <div className={`teleop-pads${config.omnidirectional ? ' two' : ''}`}>
        {config.omnidirectional ? (
          <>
            <Joystick
              axes="xy"
              label="x · y"
              rail={rail}
              disabled={disabled || (rail && axes.z !== 0)}
              onMove={(px, py) => update({ x: py, y: -px })}
            />
            <Joystick
              axes="x"
              label="z"
              disabled={disabled || (rail && translating)}
              onMove={(px) => update({ z: -px })}
            />
          </>
        ) : (
          <Joystick
            axes="xy"
            label="x · z"
            rail={rail}
            disabled={disabled}
            onMove={(px, py) => update({ x: py, y: 0, z: -px })}
          />
        )}
      </div>
      <div className="teleop-readout">
        {online || editing ? (
          <>
            <span>x {(axes.x * maxLinear).toFixed(3)}</span>
            {config.omnidirectional && <span>y {(axes.y * maxLinear).toFixed(3)}</span>}
            <span>z {(axes.z * maxAngular).toFixed(3)}</span>
            <span className="teleop-topic">{config.topic}</span>
          </>
        ) : (
          <span className="offline">Disconnected</span>
        )}
      </div>
    </div>
  );
}

export const teleopWidget = defineWidget<TeleopConfig>({
  type: 'teleop',
  name: 'Teleop',
  description: 'Drive the robot with on-screen pads, publishing velocity commands.',
  icon: GamepadIcon,
  defaultSize: { w: 6, h: 4 },
  minSize: { w: 3, h: 3 },
  component: TeleopWidget,
  properties: [
    {
      key: 'topic',
      label: 'Topic',
      kind: 'topic',
      default: 'cmd_vel',
      topicTypes: ['geometry_msgs/msg/Twist', 'geometry_msgs/msg/TwistStamped'],
      help: 'With twist_mux, one of its inputs, above autonomous navigation and below the joysticks',
    },
    {
      key: 'omnidirectional',
      label: 'Omnidirectional',
      kind: 'boolean',
      default: false,
      help: 'Two pads: x and y, and z. Otherwise one: x and z',
    },
    {
      key: 'stamped',
      label: 'TwistStamped',
      kind: 'boolean',
      default: false,
      help: 'Publish geometry_msgs/TwistStamped instead of Twist',
    },
    {
      key: 'frameId',
      label: 'Frame id',
      kind: 'string',
      default: 'base_link',
      visible: (config) => config.stamped,
    },
    {
      key: 'maxLinear',
      label: 'Max linear speed (m/s)',
      kind: 'number',
      default: 0.2,
      min: 0,
      step: 0.01,
    },
    {
      key: 'maxAngular',
      label: 'Max angular speed (rad/s)',
      kind: 'number',
      default: 0.5,
      min: 0,
      step: 0.01,
    },
    {
      key: 'rate',
      label: 'Rate (Hz)',
      kind: 'number',
      default: 10,
      min: 1,
      max: 50,
      step: 1,
      help: 'How often the command is published while a pad is held',
    },
    {
      key: 'rail',
      label: 'On rails',
      kind: 'boolean',
      default: false,
      help: 'One axis at a time: going forward does not turn, turning does not move. How the widget starts: its button switches it',
    },
  ],
});
