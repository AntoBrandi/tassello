// A pad but for its drawing: its knob follows the finger or pointer that
// grabbed it, within the pad, and springs back to the centre when released.
// Several pads work at once, one finger each.

import { useCallback, useEffect, useRef, useState } from 'react';

import type { Point } from './affine.ts';

// Knob travel from the centre, as a part of the pad's size
export const TRAVEL = 0.34;
// Around the centre, small offsets read as zero
const DEAD_ZONE = 0.08;

export interface JoystickProps {
  // 'x': horizontal only, 'y': vertical only
  axes: 'xy' | 'x' | 'y';
  // Within -1..1, x to the right, y up
  onMove: (x: number, y: number) => void;
  disabled: boolean;
  label: string;
  // An 'xy' pad moves along one axis at a time: the one it is first pushed
  // along, until it is released
  rail?: boolean;
}

export function deadZone(value: number): number {
  const magnitude = Math.abs(value);
  return magnitude < DEAD_ZONE ? 0 : (Math.sign(value) * (magnitude - DEAD_ZONE)) / (1 - DEAD_ZONE);
}

// The axis a rail pad is held on, chosen once out of the dead zone
export function railAxis({ x, y }: Point, held: 'x' | 'y' | null): 'x' | 'y' | null {
  return held ?? (Math.hypot(x, y) < DEAD_ZONE ? null : Math.abs(x) > Math.abs(y) ? 'x' : 'y');
}

// Where the knob goes: the finger is offset from the centre by so many times
// its travel, y up
export function knobAt(offset: Point, axes: JoystickProps['axes'], held: 'x' | 'y' | null): Point {
  const x = axes === 'y' || held === 'y' ? 0 : offset.x;
  const y = axes === 'x' || held === 'x' ? 0 : offset.y;
  const length = Math.max(1, Math.hypot(x, y));
  return { x: x / length, y: y / length };
}

export interface Pad {
  // Within -1..1, y up
  knob: Point;
  active: boolean;
  // By the pointer's id, and its offset from the centre (see knobAt)
  grab: (id: number, offset: Point) => boolean;
  move: (id: number, offset: Point) => void;
  // Whichever holds it, if not said
  release: (id?: number) => void;
}

export function useJoystick({ axes, onMove, disabled, rail = false }: JoystickProps): Pad {
  const holder = useRef<number | null>(null);
  const [knob, setKnob] = useState<Point>({ x: 0, y: 0 });
  const [active, setActive] = useState(false);
  const held = useRef<'x' | 'y' | null>(null);
  const latest = useRef({ axes, onMove, disabled, rail });
  latest.current = { axes, onMove, disabled, rail };

  const track = useCallback((offset: Point) => {
    const pad = latest.current;
    const start = { x: pad.axes === 'y' ? 0 : offset.x, y: pad.axes === 'x' ? 0 : offset.y };
    held.current = pad.rail && pad.axes === 'xy' ? railAxis(start, held.current) : null;
    const next = knobAt(offset, pad.axes, held.current);
    setKnob(next);
    pad.onMove(deadZone(next.x), deadZone(next.y));
  }, []);

  const grab = useCallback(
    (id: number, offset: Point) => {
      if (latest.current.disabled || holder.current !== null) {
        return false;
      }
      holder.current = id;
      setActive(true);
      track(offset);
      return true;
    },
    [track],
  );
  const move = useCallback((id: number, offset: Point) => id === holder.current && track(offset), [track]);
  const release = useCallback((id?: number) => {
    if (holder.current === null || (id !== undefined && id !== holder.current)) {
      return;
    }
    holder.current = null;
    held.current = null;
    setActive(false);
    setKnob({ x: 0, y: 0 });
    latest.current.onMove(0, 0);
  }, []);

  // A pad held while the page is hidden (app switched, screen locked) never
  // gets its pointer up: let go of it
  useEffect(() => {
    const onVisibility = () => document.visibilityState === 'hidden' && release();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [release]);
  useEffect(() => {
    if (disabled) {
      release();
    }
  }, [disabled, release]);

  return { knob, active, grab, move, release };
}
