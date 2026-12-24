// A finger on one of the extra keys: tapped, it types it; held, a modifier
// locks, the arrows and the like repeat, the others show what their corner has,
// which swiping up types too

import { useEffect, useRef, useState } from 'react';

import type { ExtraKey, Modifier } from './keys.ts';

const HOLD_MS = 400;
const REPEAT_MS = 60;
// Moved up this far: the popup
const SWIPE_PX = 18;

interface Gesture {
  pointer: number;
  y: number;
  timer: ReturnType<typeof setTimeout> | null;
  // Done by holding it: nothing more when let go
  held: boolean;
  popup: boolean;
}

export interface KeyHandlers {
  onKey: (key: ExtraKey) => void;
  // lock: until pressed again
  onModifier: (modifier: Modifier, lock: boolean) => void;
}

export function useKeyPress(key: ExtraKey, handlers: KeyHandlers) {
  const [pressed, setPressed] = useState(false);
  const [popup, setPopup] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  // The latest, for the timers
  const latest = useRef(handlers);
  latest.current = handlers;

  const end = () => {
    if (gesture.current?.timer) {
      clearTimeout(gesture.current.timer);
    }
    gesture.current = null;
    setPressed(false);
    setPopup(false);
  };
  useEffect(() => end, []);

  const type = ({ popup: up }: Gesture) => latest.current.onKey(up && key.popup ? key.popup : key);

  return {
    pressed,
    // The popup shows
    popup,
    // false: another finger is on it
    down(pointer: number, y: number): boolean {
      if (gesture.current) {
        return false;
      }
      const current: Gesture = { pointer, y, timer: null, held: false, popup: false };
      gesture.current = current;
      setPressed(true);
      const { modifier } = key;
      if (modifier) {
        current.timer = setTimeout(() => {
          current.held = true;
          latest.current.onModifier(modifier, true);
        }, HOLD_MS);
      } else if (key.repeat) {
        const repeat = () => {
          current.held = true;
          type(current);
          current.timer = setTimeout(repeat, REPEAT_MS);
        };
        current.timer = setTimeout(repeat, HOLD_MS);
      } else if (key.popup) {
        current.timer = setTimeout(() => {
          current.popup = true;
          setPopup(true);
        }, HOLD_MS);
      }
      return true;
    },
    move(pointer: number, y: number): void {
      const current = gesture.current;
      if (current?.pointer === pointer && key.popup && !current.held && !current.popup && current.y - y > SWIPE_PX) {
        current.popup = true;
        setPopup(true);
      }
    },
    up(pointer: number): void {
      const current = gesture.current;
      if (current?.pointer !== pointer) {
        return;
      }
      if (!current.held) {
        if (key.modifier) {
          latest.current.onModifier(key.modifier, false);
        } else {
          type(current);
        }
      }
      end();
    },
    cancel: end,
  };
}

// For screen readers
export function keyTitle({ title, popup }: ExtraKey): string {
  return popup ? `${title}; swipe up: ${popup.title}` : title;
}
