// The speedometer but for its drawing: its properties, and what it shows

import { useEffect, useMemo, useState } from 'react';

import { SpeedometerIcon } from '../../icons.tsx';
import { useTopic } from '../../target.tsx';
import type { WidgetBase } from '../types.ts';
import { motionOf, STOPPED, TWIST, TWIST_STAMPED, type Motion } from './model.ts';

export interface SpeedometerConfig {
  topic: string;
  maxSpeed: number;
  timeout: number;
}

// Commands a second at most: the needle eases from one to the next
const MAX_RATE = 20;

export interface SpeedReading {
  // Stopped until the first command, and once the latest is too old
  motion: Motion;
  // Shown instead of the turn
  problem: { text: string; error: boolean } | null;
}

export function useSpeed(config: SpeedometerConfig): SpeedReading {
  const topic = config.topic.trim();
  const { message, messageType, status, error } = useTopic(topic, MAX_RATE);
  const motion = useMemo(() => motionOf(messageType, message), [messageType, message]);

  // Each command stands for the timeout, then the robot is taken as stopped
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    setExpired(false);
    if (message === null || !(config.timeout > 0)) {
      return;
    }
    const timer = setTimeout(() => setExpired(true), config.timeout * 1000);
    return () => clearTimeout(timer);
  }, [message, config.timeout]);

  let problem: { text: string; error: boolean } | null = null;
  if (!topic) {
    problem = { text: 'No velocity topic: set one in edit mode', error: true };
  } else if (message !== null && !motion) {
    problem = { text: `${topic} is a ${messageType}, not a Twist or TwistStamped`, error: true };
  } else if (status !== 'streaming' && message === null) {
    problem = { text: error || 'Connecting…', error: status === 'error' };
  }
  return { motion: motion && !expired ? motion : STOPPED, problem };
}

export const speedometer: WidgetBase<SpeedometerConfig> = {
  type: 'speedometer',
  name: 'Speedometer',
  description: 'The robot’s speed on a dial, from its velocity commands.',
  icon: SpeedometerIcon,
  defaultSize: { w: 4, h: 4 },
  minSize: { w: 3, h: 3 },
  properties: [
    {
      key: 'topic',
      label: 'Topic',
      kind: 'topic',
      default: 'cmd_vel',
      topicTypes: [TWIST, TWIST_STAMPED],
      help: 'Velocity commands, Twist or TwistStamped: e.g. those the base controller follows, twist_mux’s output',
    },
    {
      key: 'maxSpeed',
      label: 'Max speed (m/s)',
      kind: 'number',
      default: 1,
      min: 0.01,
      step: 0.05,
      help: 'The end of the scale: faster commands are shown there, in red',
    },
    {
      key: 'timeout',
      label: 'Timeout (s)',
      kind: 'number',
      default: 0.5,
      min: 0,
      step: 0.1,
      help: 'Without a new command for this long the robot is taken as stopped, as base controllers do (cmd_vel_timeout). 0: the latest command stands',
    },
  ],
};
