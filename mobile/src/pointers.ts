// The fingers on a view, each followed from when it touches it, as a page's
// pointers: no scrolling starts from them, and those on another view are its
// own, at the same time. For a GestureDetector around the view.

import { useMemo, useRef } from 'react';
import { usePanGesture, type PanGesture, type TouchData } from 'react-native-gesture-handler';

import type { Point } from '../../src/client/widgets/affine.ts';

export interface PointerHandlers {
  // By the finger, and where in the view
  down: (id: number, point: Point) => void;
  move: (id: number, point: Point) => void;
  // cancelled: taken by the system, not lifted
  up: (id: number, cancelled: boolean) => void;
}

// sideways: only fingers going so are its own, the others scroll the panel.
// enabled: false for a view that is only looked at
export function usePointers(handlers: PointerHandlers, sideways = false, enabled = true): PanGesture {
  const latest = useRef(handlers);
  latest.current = handlers;
  const config = useMemo(() => {
    const down = new Set<number>();
    const each = (handle: (touch: TouchData) => void) => (event: { changedTouches: TouchData[] }) =>
      event.changedTouches.forEach(handle);
    const lift = (id: number, cancelled: boolean) => {
      if (down.delete(id)) {
        latest.current.up(id, cancelled);
      }
    };
    return {
      enabled,
      // Else its own from the first touch
      ...(sideways
        ? { activeOffsetX: [-6, 6] as [number, number], failOffsetY: [-14, 14] as [number, number] }
        : { minDistance: 0 }),
      onTouchesDown: each(({ id, x, y }) => {
        down.add(id);
        latest.current.down(id, { x, y });
      }),
      onTouchesMove: each(({ id, x, y }) => {
        if (down.has(id)) {
          latest.current.move(id, { x, y });
        }
      }),
      onTouchesUp: each(({ id }) => lift(id, false)),
      onTouchesCancel: each(({ id }) => lift(id, true)),
      // However it ended, none is left on it
      onFinalize: () => [...down].forEach((id) => lift(id, true)),
    };
  }, [sideways, enabled]);
  return usePanGesture(config);
}
