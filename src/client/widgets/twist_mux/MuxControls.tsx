// The joystick relay's bar, under the Twist Mux's toolbar: its priority
// (Autonomous or Manual) and turbo steps (see controls.ts)

import { useEffect, useState } from 'react';

import type { MuxRelay, StepRange } from '../../../shared/twist_mux.ts';
import { GamepadIcon, MinusIcon, PlusIcon, UndoIcon } from '../../icons.tsx';
import {
  MAX_SEGMENTS,
  relayControls,
  segmentHeight,
  stepKind,
  type MuxControls,
  type RelayButton,
  type RelayStepper,
} from './controls.ts';
import { stepText, turboSpeeds } from './model.ts';

// A second click within this long confirms a release
const CONFIRM_MS = 3000;

// A button that asks twice: the first click arms it for CONFIRM_MS
export function useConfirm(): { armed: boolean; arm: () => void; disarm: () => void } {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) {
      return;
    }
    const timer = setTimeout(() => setArmed(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  return { armed, arm: () => setArmed(true), disarm: () => setArmed(false) };
}

function StepMeter({ range, steps, label }: { range: StepRange | null; steps: number; label: string }) {
  const text = stepText(range, steps);
  return (
    <span className="mux-step" role="img" aria-label={`${label}: step ${text}`}>
      {steps <= MAX_SEGMENTS && (
        <span className="mux-step-bars" aria-hidden="true">
          {Array.from({ length: steps }, (_, i) => (
            <span key={i} className={`mux-step-bar ${stepKind(range, i + 1)}`} style={{ height: segmentHeight(i, steps) }} />
          ))}
        </span>
      )}
      <span className="mux-step-text">{text}</span>
    </span>
  );
}

function StepButton({ button, label, icon: Icon }: { button: RelayButton; label: string; icon: typeof PlusIcon }) {
  return (
    <button
      type="button"
      className={`mux-step-button${button.pending ? ' pending' : ''}`}
      disabled={button.disabled}
      title={button.title}
      aria-label={label}
      onClick={button.press}
    >
      <Icon width={13} height={13} />
    </button>
  );
}

function Stepper({ stepper: { label, title, range, steps, down, up } }: { stepper: RelayStepper }) {
  return (
    <span className="mux-stepper" title={title}>
      <span className="mux-control-label">{label}</span>
      <StepButton button={down} label={`${label} ${down.label.toLowerCase()}`} icon={MinusIcon} />
      <StepMeter range={range} steps={steps} label={label} />
      <StepButton button={up} label={`${label} ${up.label.toLowerCase()}`} icon={PlusIcon} />
    </span>
  );
}

export function RelayBar({ relay, controls }: { relay: MuxRelay; controls: MuxControls }) {
  const { title, modes, steppers, reset } = relayControls(relay, controls);
  const speeds = turboSpeeds(relay);
  return (
    <div className="mux-controls" role="toolbar" aria-label="Joystick relay">
      <span className="mux-relay" title={title}>
        <GamepadIcon width={15} height={15} />
        {relay.error && <span className="mux-relay-error" aria-hidden="true" />}
      </span>
      <span className={`mux-mode${modes[0].pending ? ' pending' : ''}`} role="group" aria-label="Joystick priority">
        {modes.map((mode, i) => (
          <button
            key={mode.label}
            type="button"
            className={`mux-mode-button${mode.active ? ' active' : ''}${i === 1 ? ' manual' : ''}`}
            aria-pressed={mode.active}
            disabled={mode.disabled}
            title={mode.title}
            onClick={mode.press}
          >
            {mode.label}
          </button>
        ))}
      </span>
      {steppers.map((stepper) => (
        <Stepper key={stepper.label} stepper={stepper} />
      ))}
      {reset && <StepButton button={reset} label={reset.label} icon={UndoIcon} />}
      {speeds && (
        <span className="mux-speeds" title={speeds.title}>
          {speeds.text}
        </span>
      )}
    </div>
  );
}
