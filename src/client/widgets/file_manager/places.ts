// Where the file manager offers to go: home, the root, the widget's own
// folder, the ROS installations and workspaces sourced, the bookmarks (the
// widget's, and those made while using it).

import { useEffect, useMemo, useState, type ComponentType, type SVGProps } from 'react';

import type { FsPlaces } from '../../../shared/file_manager.ts';
import { BookmarkIcon, FolderIcon, HardDriveIcon, HomeIcon, RobotIcon } from '../../icons.tsx';
import { useApi } from '../../target.tsx';
import { baseName, displayPath, isWithin, typedPath } from './model.ts';

export interface Place {
  name: string;
  path: string;
  kind: 'home' | 'root' | 'folder' | 'ros' | 'bookmark';
  // A bookmark made while using it: removed there
  removable: boolean;
}

export const PLACE_ICONS: Record<Place['kind'], ComponentType<SVGProps<SVGSVGElement>>> = {
  home: HomeIcon,
  root: HardDriveIcon,
  folder: FolderIcon,
  ros: RobotIcon,
  bookmark: BookmarkIcon,
};

export function placeSections(places: readonly Place[]): { key: string; title: string; list: Place[] }[] {
  return [
    { key: 'places', title: 'Places', list: places.filter((place) => place.kind !== 'ros' && place.kind !== 'bookmark') },
    { key: 'ros', title: 'ROS', list: places.filter((place) => place.kind === 'ros') },
    { key: 'bookmarks', title: 'Bookmarks', list: places.filter((place) => place.kind === 'bookmark') },
  ].filter(({ list }) => list.length > 0);
}

// The deepest place holding the folder
export function placeOf(places: readonly Place[], folder: string): Place | null {
  return places.reduce<Place | null>(
    (best, place) => (isWithin(folder, place.path) && (!best || place.path.length > best.path.length) ? place : best),
    null,
  );
}

// Bookmarks made while using it, by widget and robot: kept by the browser; a
// phone keeps them until the panels are left
const BOOKMARKS_KEY = 'tassello.fileManager.bookmarks';
const made = new Map<string, string[]>();

function storedBookmarks(key: string): string[] {
  const known = made.get(key);
  if (known) {
    return known;
  }
  try {
    const stored = JSON.parse(localStorage.getItem(BOOKMARKS_KEY) ?? '{}') as Record<string, string[]>;
    return Array.isArray(stored[key]) ? stored[key] : [];
  } catch {
    return [];
  }
}

function storeBookmarks(key: string, bookmarks: string[]): void {
  made.set(key, bookmarks);
  try {
    const stored = JSON.parse(localStorage.getItem(BOOKMARKS_KEY) ?? '{}') as Record<string, string[]>;
    if (bookmarks.length > 0) {
      stored[key] = bookmarks;
    } else {
      delete stored[key];
    }
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(stored));
  } catch {
    // No storage: until it is left
  }
}

export function usePlaces({ sessionKey, start, bookmarks: own, folder, root }: {
  sessionKey: string;
  // The widget's, as configured: its folder, its bookmarks, one a line
  start: string;
  bookmarks: string;
  // Shown; '' not known yet
  folder: string;
  // Which it stays in, null: goes anywhere
  root: string | null;
}) {
  const api = useApi();
  const [known, setKnown] = useState<FsPlaces | null>(null);
  const [added, setAdded] = useState(() => storedBookmarks(sessionKey));
  useEffect(() => {
    api.fs.places().then(setKnown, () => setKnown({ home: '', user: '', ros: [] }));
  }, [api]);
  const home = known?.home ?? '';

  const places = useMemo((): Place[] => {
    const list: Place[] = [];
    const add = (kind: Place['kind'], path: string, name = baseName(path), removable = false) => {
      if ((root === null || isWithin(path, root)) && !list.some((other) => other.path === path && other.kind === kind)) {
        list.push({ name, path, kind, removable });
      }
    };
    if (home) {
      add('home', home, known?.user ? `Home (${known.user})` : 'Home');
    }
    if (root === null) {
      add('root', '/', 'The root');
    }
    const startPath = root ?? (start.startsWith('/') ? start : null);
    if (startPath && startPath !== home && startPath !== '/') {
      add('folder', startPath);
    }
    for (const workspace of known?.ros ?? []) {
      add('ros', workspace.path, workspace.name);
    }
    for (const line of own.split('\n')) {
      if (line.trim()) {
        add('bookmark', typedPath(line, '/', home));
      }
    }
    for (const path of added) {
      add('bookmark', typedPath(path, '/', home), undefined, true);
    }
    return list;
  }, [home, known, root, start, own, added]);

  const keep = (next: string[]) => {
    setAdded(next);
    storeBookmarks(sessionKey, next);
  };
  const canBookmark = folder !== '' && !places.some((place) => place.kind === 'bookmark' && place.path === folder);
  return {
    home,
    places,
    canBookmark,
    bookmark: () => canBookmark && keep([...added, displayPath(folder, home)]),
    removeBookmark: (path: string) => keep(added.filter((other) => typedPath(other, '/', home) !== path)),
  };
}
