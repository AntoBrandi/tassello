// Whether the phone is set to move less

import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

let reduced = false;
const listeners = new Set<() => void>();

function change(next: boolean): void {
  reduced = next;
  listeners.forEach((listener) => listener());
}

void AccessibilityInfo.isReduceMotionEnabled().then(change);
AccessibilityInfo.addEventListener('reduceMotionChanged', change);

export const reducedMotion = () => reduced;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, reducedMotion);
}
