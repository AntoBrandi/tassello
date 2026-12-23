// Whether the robot still knows this phone, and as whom: its key ends there or
// with its user, whose role may change

import { useSyncExternalStore } from 'react';

export interface Session {
  signedOut: boolean;
  // Grows when the panels must start again, as another user's
  starts: number;
}

let session: Session = { signedOut: false, starts: 0 };
const listeners = new Set<() => void>();

function set(next: Session): void {
  session = next;
  listeners.forEach((listener) => listener());
}

export function setSignedOut(): void {
  if (!session.signedOut) {
    set({ ...session, signedOut: true });
  }
}

// What loading the page again is to the page
export function startAgain(): void {
  set({ ...session, starts: session.starts + 1 });
}

// ── The panel shown ──

let show: ((hash: string) => void) | null = null;

// hash: panelHash(…), a widget's choice
export function goTo(hash: string): void {
  show?.(hash);
}

export function onGoTo(listener: (hash: string) => void): () => void {
  show = listener;
  return () => {
    show = null;
  };
}

export function useSession(): Session {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => session,
  );
}
