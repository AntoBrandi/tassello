// The disks of the servers the page reaches (src/server/disks.ts), read every
// 30 s while the page is shown, once for all the widgets showing a server's:
// the disk status widgets, the file managers' sidebars and overviews.

import { useCallback, useSyncExternalStore } from 'react';

import type { FsDisk } from '../../shared/file_manager.ts';
import type { FsApi } from '../api.ts';
import { useApi } from '../target.tsx';

export interface Disks {
  // null until read
  disks: FsDisk[] | null;
  // Of the last reading; the disks read before are kept
  error: string | null;
}

const DISKS_MS = 30_000;
const NONE: Disks = { disks: null, error: null };

// A server's disks, while widgets show them
interface Watch {
  fs: FsApi;
  listeners: Set<() => void>;
  latest: Disks;
  timer: ReturnType<typeof setInterval>;
  reading: boolean;
}

// By the base of the API they are read with: '' this server, or a robot's
const watches = new Map<string, Watch>();

function read(watch: Watch): void {
  if (watch.reading || document.visibilityState !== 'visible') {
    return;
  }
  watch.reading = true;
  const publish = (disks: Disks) => {
    watch.latest = disks;
    watch.listeners.forEach((listener) => listener());
  };
  watch.fs
    .disks()
    .then(
      (disks) => publish({ disks, error: null }),
      (e: unknown) => publish({ disks: watch.latest.disks, error: e instanceof Error ? e.message : String(e) }),
    )
    .finally(() => {
      watch.reading = false;
    });
}

// Shown again: read now rather than at the next tick
function onVisibility(): void {
  if (document.visibilityState === 'visible') {
    watches.forEach(read);
  }
}

// Forgotten once no widget shows them
function watchDisks(base: string, fs: FsApi, listener: () => void): () => void {
  let watch = watches.get(base);
  if (!watch) {
    const made: Watch = { fs, listeners: new Set(), latest: NONE, timer: setInterval(() => read(made), DISKS_MS), reading: false };
    watch = made;
    if (watches.size === 0) {
      document.addEventListener('visibilitychange', onVisibility);
    }
    watches.set(base, made);
    read(made);
  }
  const watched = watch;
  watched.listeners.add(listener);
  return () => {
    watched.listeners.delete(listener);
    if (watched.listeners.size === 0 && watches.get(base) === watched) {
      clearInterval(watched.timer);
      watches.delete(base);
      if (watches.size === 0) {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    }
  };
}

// The disks of the server the widget reaches, while enabled
export function useDisks(enabled = true): Disks {
  const api = useApi();
  const subscribe = useCallback(
    (listener: () => void) => (enabled ? watchDisks(api.base, api.fs, listener) : () => {}),
    [api, enabled],
  );
  return useSyncExternalStore(subscribe, () => (enabled ? (watches.get(api.base)?.latest ?? NONE) : NONE));
}

// Reads them again now (a button's)
export function readDisksNow(base: string): void {
  const watch = watches.get(base);
  if (watch) {
    read(watch);
  }
}
