// Files going between the phone and the robot, seen under the panels while
// they do (panels/Transfers.tsx)

import { useSyncExternalStore } from 'react';
import { host } from 'tassello/host';

import { notify } from '../../src/client/notifications.tsx';
import { formatSize } from '../../src/client/widgets/file_manager/model.ts';
import type { MobileAnswer, MobileFile, MobileTransfer } from '../../src/shared/mobile.ts';
import { setSignedOut } from './session.ts';

// Redrawn at most this often
const SHOWN_MS = 250;

export interface Transfer {
  id: number;
  name: string;
  // Its size, null if not known; what went so far
  size: number | null;
  done: number;
  toRobot: boolean;
  cancel: () => void;
}

let transfers: Transfer[] = [];
let count = 0;
const listeners = new Set<() => void>();

function set(next: Transfer[]): void {
  transfers = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTransfers(): Transfer[] {
  return useSyncExternalStore(subscribe, () => transfers);
}

export function transferText({ done, size }: Transfer): string {
  return size ? `${formatSize(done)} of ${formatSize(size)}` : formatSize(done);
}

// The robot's answer; null: cancelled, or nowhere to go
async function follow(
  about: Pick<Transfer, 'name' | 'size' | 'toRobot'>,
  start: (progress: (bytes: number) => void) => MobileTransfer<MobileAnswer | null>,
): Promise<MobileAnswer | null> {
  const id = ++count;
  let cancelled = false;
  let shownAt = 0;
  const transfer = start((done) => {
    const at = Date.now();
    if (cancelled || at - shownAt < SHOWN_MS) {
      return;
    }
    shownAt = at;
    const now = { ...about, id, done, cancel };
    set(transfers.some((other) => other.id === id) ? transfers.map((other) => (other.id === id ? now : other)) : [...transfers, now]);
  });
  const cancel = () => {
    cancelled = true;
    transfer.cancel();
  };
  try {
    const answer = await transfer.result;
    if (answer?.status === 401) {
      setSignedOut();
    }
    return answer;
  } catch (e) {
    if (cancelled) {
      return null;
    }
    throw e;
  } finally {
    set(transfers.filter((other) => other.id !== id));
  }
}

// What the robot says is wrong, else null
export function refusal({ status, body }: MobileAnswer): string | null {
  if (status >= 200 && status < 300) {
    return null;
  }
  try {
    const { error } = JSON.parse(body) as { error?: unknown };
    if (typeof error === 'string') {
      return error;
    }
  } catch {
    // Not its own words
  }
  return `The robot answered ${status}`;
}

// A file of the robot's (path: /api/…), kept where the user says
export async function download(path: string, name: string): Promise<void> {
  try {
    const answer = await follow({ name, size: null, toRobot: false }, (progress) => host.save(path, name, progress));
    const problem = answer && refusal(answer);
    if (problem) {
      throw new Error(problem);
    }
    if (answer) {
      notify(`Saved ${name}`);
    }
  } catch (e) {
    notify(`Could not save ${name}: ${e instanceof Error ? e.message : e}`, 'error');
  }
}

// One the user chose, as the body of a POST; null: cancelled
export function upload(file: MobileFile, path: string): Promise<MobileAnswer | null> {
  return follow({ name: file.name, size: file.size < 0 ? null : file.size, toRobot: true }, (progress) => host.upload(file, path, progress));
}
