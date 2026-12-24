// The row of extra keys under the terminal, Termux's: tapped, they type into
// the terminal without taking its focus, so that the on-screen keyboard stays.
// Ctrl, Alt and Shift light up for the next key (tap twice, or hold, to keep
// them); swiping up on a key, or holding it, types what its corner shows; the
// arrows and the like repeat while held.

import type { PointerEvent } from 'react';

import { keyTitle, useKeyPress, type KeyHandlers } from './key_press.ts';
import type { ExtraKey } from './keys.ts';
import type { ModifierState, ModifierStates } from './modifiers.ts';

function KeyButton({ extraKey, state, ...handlers }: { extraKey: ExtraKey; state: ModifierState } & KeyHandlers) {
  const { pressed, popup, down, move, up, cancel } = useKeyPress(extraKey, handlers);
  const title = keyTitle(extraKey);
  return (
    <button
      type="button"
      tabIndex={-1}
      className={`terminal-key${pressed ? ' pressed' : ''}${extraKey.label.length > 2 ? ' word' : ''}`}
      data-state={extraKey.modifier ? state : undefined}
      aria-pressed={extraKey.modifier ? state !== 'off' : undefined}
      aria-label={title}
      title={title}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        if (event.button === 0 && down(event.pointerId, event.clientY)) {
          event.currentTarget.setPointerCapture(event.pointerId);
        }
      }}
      onPointerMove={(event) => move(event.pointerId, event.clientY)}
      onPointerUp={(event) => up(event.pointerId)}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    >
      {extraKey.label}
      {extraKey.popup && <span className="terminal-key-popup">{extraKey.popup.label}</span>}
      {popup && extraKey.popup && <span className="terminal-key-bubble">{extraKey.popup.label}</span>}
      {state === 'locked' && <span className="terminal-key-lock" aria-hidden="true" />}
    </button>
  );
}

export function ExtraKeys({ rows, modifiers, ...handlers }: { rows: ExtraKey[][]; modifiers: ModifierStates } & KeyHandlers) {
  return (
    <div
      className="terminal-keys"
      role="toolbar"
      aria-label="Extra keys"
      // Not the terminal's focus: the on-screen keyboard would close
      onMouseDown={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {rows.map((row, index) => (
        <div key={index} className="terminal-keys-row">
          {row.map((key, column) => (
            <KeyButton
              key={column}
              extraKey={key}
              state={key.modifier ? modifiers[key.modifier] : 'off'}
              {...handlers}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
