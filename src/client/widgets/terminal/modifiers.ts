// The extra keys' Ctrl, Alt and Shift: tapped, for the next key; twice, or
// held, until tapped again

import { useMemo, useSyncExternalStore } from 'react';

import { withModifiers, type Modifier, type Modifiers } from './keys.ts';

export type ModifierState = 'off' | 'once' | 'locked';
export type ModifierStates = Record<Modifier, ModifierState>;

// Tapped twice within this: a modifier stays
const DOUBLE_TAP_MS = 350;

export class ModifierKeys {
  states: ModifierStates = { ctrl: 'off', alt: 'off', shift: 'off' };
  private readonly listeners = new Set<() => void>();
  private readonly tapped: Record<Modifier, number> = { ctrl: -Infinity, alt: -Infinity, shift: -Infinity };

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get held(): Modifiers {
    const { ctrl, alt, shift } = this.states;
    return { ctrl: ctrl !== 'off', alt: alt !== 'off', shift: shift !== 'off' };
  }

  // lock: held
  readonly press = (modifier: Modifier, lock: boolean, now = performance.now()): void => {
    const twice = now - this.tapped[modifier] < DOUBLE_TAP_MS;
    this.tapped[modifier] = now;
    const state = this.states[modifier];
    this.change({ ...this.states, [modifier]: lock || (state === 'once' && twice) ? 'locked' : state === 'off' ? 'once' : 'off' });
  };

  // A key was typed: those held once are let go
  release(): void {
    const { ctrl, alt, shift } = this.states;
    if ([ctrl, alt, shift].includes('once')) {
      const letGo = (state: ModifierState): ModifierState => (state === 'once' ? 'off' : state);
      this.change({ ctrl: letGo(ctrl), alt: letGo(alt), shift: letGo(shift) });
    }
  }

  // What the keyboard typed, with those held
  apply(data: string): string {
    const modified = withModifiers(data, this.held);
    if (modified === null) {
      return data;
    }
    this.release();
    return modified;
  }

  private change(states: ModifierStates): void {
    this.states = states;
    this.listeners.forEach((listener) => listener());
  }
}

export function useModifiers(): { modifiers: ModifierKeys; states: ModifierStates } {
  const modifiers = useMemo(() => new ModifierKeys(), []);
  return { modifiers, states: useSyncExternalStore(modifiers.subscribe, () => modifiers.states) };
}
