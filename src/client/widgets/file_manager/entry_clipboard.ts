// Entries cut or copied: pasted into any file manager on the same robot. And
// what one file manager moved or deleted, which the files open in the others
// follow.

import { useSyncExternalStore } from 'react';

import type { FileManagerAction } from './session.ts';

export interface Clipped {
  robot: string;
  paths: string[];
  cut: boolean;
}

let clipped: Clipped | null = null;
const listeners = new Set<() => void>();

export function clippedEntries(): Clipped | null {
  return clipped;
}

export function clip(next: Clipped | null): void {
  clipped = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useClipped(): Clipped | null {
  return useSyncExternalStore(subscribe, clippedEntries);
}

const followers = new Set<{ robot: string; dispatch: (action: FileManagerAction) => void }>();

export function follow(robot: string, dispatch: (action: FileManagerAction) => void): () => void {
  const follower = { robot, dispatch };
  followers.add(follower);
  return () => void followers.delete(follower);
}

export function announce(robot: string, action: FileManagerAction): void {
  followers.forEach((follower) => follower.robot === robot && follower.dispatch(action));
}
