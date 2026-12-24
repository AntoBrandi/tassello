// What an operator does with a twist_mux from its inspector: its joystick
// relay's priority (Autonomous or Manual) and turbo steps, as a joystick's
// buttons do; its locks, locked or released. Each asks the server
// (twistmux.control), which sends the relay's goals and publishes the locks'
// messages; what changes comes back with the mux's state.

import type { MuxControl, MuxRelay, RelayAction, StepRange } from '../../../shared/twist_mux.ts';

export const NOT_ALLOWED = 'Takes an operator';

export interface MuxControls {
  // An operator's, or more, on the robot the widget reaches
  allowed: boolean;
  // The control being sent, by key: the others wait
  pending: string | null;
  send: (key: string, control: MuxControl) => void;
}

// The relay's bar, but for its drawing
export interface RelayButton {
  label: string;
  title: string;
  // It is so already
  active: boolean;
  disabled: boolean;
  pending: boolean;
  press: () => void;
}

export interface RelayStepper {
  label: string;
  title: string;
  range: StepRange | null;
  steps: number;
  down: RelayButton;
  up: RelayButton;
}

export interface RelayControls {
  title: string;
  // Autonomous, then Manual: they toggle one priority
  modes: RelayButton[];
  steppers: RelayStepper[];
  // null: without turbo
  reset: RelayButton | null;
}

export function relayControls(relay: MuxRelay, { allowed, pending, send }: MuxControls): RelayControls {
  const { node, turbo, manual, lock, actions } = relay;
  // why: it cannot, '' if it can
  const button = (action: RelayAction, label: string, title: string, why: string, active = false): RelayButton => ({
    label,
    title: active ? title : why || title,
    active,
    disabled: pending !== null || (!active && why !== ''),
    pending: pending === action,
    press: () => !active && send(action, { kind: 'relay', action }),
  });
  const cannot = (action: RelayAction, what: string) =>
    !allowed ? NOT_ALLOWED : !actions.includes(action) ? `${node} serves no ${what}` : '';

  const mode = (label: string, isManual: boolean, what: string) => {
    const active = manual === isManual;
    const why = cannot('priority', 'priority action') || (manual === null ? 'Its priority is not known yet' : '');
    return button('priority', label, active ? what : `${what}. Toggles ${node}’s priority`, why, active);
  };
  const step = (action: RelayAction, label: string, atEnd: boolean, end: number) =>
    button(action, label, `${label}: ${node}’s ${action}`, cannot(action, action) || (atEnd ? `Already at step ${end}` : ''));
  const stepper = (label: string, title: string, range: StepRange | null, steps: number, down: RelayAction, up: RelayAction) => ({
    label,
    title,
    range,
    steps,
    down: step(down, 'Slower', range !== null && range.high <= 1, 1),
    up: step(up, 'Faster', range !== null && range.low >= steps, steps),
  });

  return {
    title: [
      `${node}: twist_mux’s joystick relay`,
      relay.inputTopic && `Takes the joystick’s commands on ${relay.inputTopic}`,
      relay.outputTopic &&
        `Publishes them, scaled by its turbo, on ${relay.outputTopic}${relay.input ? ` (the mux’s input ${relay.input})` : ''}`,
      relay.priorityTopic && `Publishes its priority on ${relay.priorityTopic}${lock ? ` (the mux’s lock ${lock})` : ''}`,
      relay.error,
    ]
      .filter(Boolean)
      .join('\n'),
    modes: [
      mode('Autonomous', false, 'Autonomous: the joystick’s commands do not pass, the other inputs drive'),
      mode(
        'Manual',
        true,
        `Manual: the joystick’s commands pass${lock ? `, and its lock ${lock} masks the inputs below it` : ''}`,
      ),
    ],
    steppers: !turbo
      ? []
      : [
          stepper(
            'Speed',
            'The turbo step of the linear velocities (and, up or down, of turning too)',
            relay.linearStep,
            turbo.steps,
            'turbo-decrease',
            'turbo-increase',
          ),
          ...(actions.includes('turbo-angular-increase') || actions.includes('turbo-angular-decrease')
            ? [
                stepper(
                  'Turn',
                  'The turbo step of turning alone',
                  relay.angularStep,
                  turbo.steps,
                  'turbo-angular-decrease',
                  'turbo-angular-increase',
                ),
              ]
            : []),
        ],
    reset:
      turbo &&
      button('turbo-reset', 'Reset the turbo', `Reset the turbo: back to step ${turbo.initStep}`, cannot('turbo-reset', 'turbo reset')),
  };
}

// Of a step in a meter of them, as far as it is known
export function stepKind(range: StepRange | null, step: number): 'on' | 'maybe' | 'off' {
  return !range ? 'maybe' : step <= range.low ? 'on' : step <= range.high ? 'maybe' : 'off';
}

// Beyond this many steps, the meter is its text only
export const MAX_SEGMENTS = 10;

export function segmentHeight(i: number, steps: number): number {
  return 6 + (8 * i) / Math.max(1, steps - 1);
}
