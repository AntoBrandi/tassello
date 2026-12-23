// The button but for its drawing: its properties, and its command, run and
// stopped

import { useEffect, useState } from 'react';

import type { CommandState } from '../../shared/protocol.ts';
import { home } from '../connections.ts';
import { TerminalIcon } from '../icons.tsx';
import { useCommandState, useTarget } from '../target.tsx';
import type { WidgetBase, WidgetProps } from './types.ts';

export interface ButtonConfig {
  label: string;
  command: string;
  confirm: boolean;
  allowStop: boolean;
  showOutput: boolean;
  color: string;
  runningColor: string;
}

// Gives up waiting for the server to report a command started
const START_TIMEOUT_MS = 5000;

// Black or white, whichever reads better on the colour
export function textColorOn(color: string): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) {
    return '#fff';
  }
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? '#111' : '#fff';
}

function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function outcome(state: CommandState): { text: string; ok: boolean } {
  if (state.error) {
    return { text: state.error, ok: false };
  }
  if (state.signal) {
    return { text: `Stopped (${state.signal})`, ok: false };
  }
  if (state.exitCode === 0) {
    return { text: 'Done', ok: true };
  }
  return { text: `Exit code ${state.exitCode}`, ok: false };
}

// What to ask before running or stopping the command
export interface CommandQuestion {
  title: string;
  // The command, or what stopping it does
  command?: string;
  message?: string;
  confirmLabel: string;
  danger?: boolean;
}

export interface CommandButton {
  label: string;
  busy: boolean;
  // How the command goes, or went; null if it was never run
  status: { text: string; ok: boolean | null } | null;
  output: string;
  press: () => Promise<void>;
}

export function useCommandButton(
  { config, instance, panelId, editing }: WidgetProps<ButtonConfig>,
  ask: (question: CommandQuestion) => Promise<boolean>,
  warn: (problem: string) => void,
): CommandButton {
  // Run by this server, which has the robot reached run it
  const { robot } = useTarget();
  const state = useCommandState(panelId, instance.id, robot);
  // Clicked, and the server has not reported the command's state since
  const [starting, setStarting] = useState<{ from: CommandState | undefined; at: number } | null>(null);
  const [, setTick] = useState(0);

  const running = state?.running ?? false;
  const busy = running || starting !== null;
  const label = config.label || 'Run';

  useEffect(() => {
    if (starting && state !== starting.from) {
      setStarting(null);
    }
  }, [state, starting]);

  // Ticks the elapsed time
  useEffect(() => {
    if (!busy) {
      return;
    }
    const timer = setInterval(() => {
      setTick((tick) => tick + 1);
      setStarting((s) => (s && Date.now() - s.at > START_TIMEOUT_MS ? null : s));
    }, 1000);
    return () => clearInterval(timer);
  }, [busy]);

  const press = async () => {
    if (editing) {
      return;
    }
    const target = { panelId, widgetId: instance.id, robot };
    if (running) {
      if (
        config.allowStop &&
        (await ask({
          title: `Stop "${label}"?`,
          message: 'The command gets SIGINT, then SIGTERM and SIGKILL if it does not stop.',
          confirmLabel: 'Stop',
          danger: true,
        }))
      ) {
        home().send({ type: 'command.stop', ...target });
      }
      return;
    }
    if (busy) {
      return;
    }
    if (!config.command.trim()) {
      warn(`"${label}" has no command: set one in edit mode`);
      return;
    }
    if (config.confirm && !(await ask({ title: `Run "${label}"?`, command: config.command, confirmLabel: 'Run' }))) {
      return;
    }
    if (home().send({ type: 'command.run', ...target })) {
      setStarting({ from: state, at: Date.now() });
    } else {
      warn('Not connected to the robot');
    }
  };

  let status: CommandButton['status'] = null;
  if (busy) {
    const elapsed = running && state ? duration(home().serverNow() - state.startedAt) : '';
    status = { text: `Running ${elapsed}${running && config.allowStop ? ' · press to stop' : ''}`, ok: null };
  } else if (state) {
    const { text, ok } = outcome(state);
    status = { text: `${ok ? '✓' : '✗'} ${text}`, ok };
  }
  return { label, busy, status, output: state?.output ?? '', press };
}

export const button: WidgetBase<ButtonConfig> = {
  type: 'button',
  name: 'Button',
  description: 'Run a bash command on the robot, e.g. start a service or a launch file.',
  icon: TerminalIcon,
  defaultSize: { w: 3, h: 1 },
  minSize: { w: 1, h: 1 },
  properties: [
    { key: 'label', label: 'Label', kind: 'string', default: 'Run' },
    {
      key: 'command',
      label: 'Bash command',
      kind: 'text',
      default: '',
      placeholder: 'ros2 launch my_robot navigation.launch.py',
      help: "Runs with bash -c, as the server's user, in the workspace's environment",
    },
    { key: 'confirm', label: 'Ask before running', kind: 'boolean', default: false },
    {
      key: 'allowStop',
      label: 'Press again to stop',
      kind: 'boolean',
      default: true,
      help: 'While the command runs, pressing the button stops it',
    },
    {
      key: 'showOutput',
      label: 'Show output',
      kind: 'boolean',
      default: false,
      help: 'The last lines the command printed, below the button',
    },
    { key: 'color', label: 'Colour', kind: 'color', default: '#2f6fed' },
    { key: 'runningColor', label: 'Colour while running', kind: 'color', default: '#e8890c' },
  ],
};
