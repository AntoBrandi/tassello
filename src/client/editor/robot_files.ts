// The browsing of the robot's directories for a file of a kind, or a folder:
// what a page's FileBrowser and a phone's (mobile/src/robot_files.tsx) show

import { useEffect, useRef, useState } from 'react';

import type { DirectoryListing, FileKind } from '../api.ts';
import { useApi } from '../target.tsx';

// What differs between the kinds of file
export const KINDS: Record<FileKind, { title: string; none: string; icon: string }> = {
  image: { title: 'Choose an image of the robot', none: 'No folder nor image here', icon: '🖼' },
  'behavior-tree': { title: 'Choose a behavior tree of the robot', none: 'No folder nor XML file here', icon: '🌳' },
  bag: { title: 'Choose a rosbag of the robot', none: 'No folder nor rosbag here', icon: '🎞' },
  yaml: { title: 'Choose a parameter file of the robot', none: 'No folder nor YAML file here', icon: '📄' },
  folder: { title: 'Choose a folder of the robot', none: 'No folder here', icon: '📁' },
};

// From start: a directory, or a file in it; home if not a path. Folders are
// chosen by going into them.
export function useRobotFiles(kind: FileKind, start: string) {
  const api = useApi();
  const [dir, setDir] = useState(() => {
    if (!start.startsWith('/') && !start.startsWith('~/')) {
      return '~';
    }
    return kind !== 'folder' && /\.[A-Za-z0-9]+$/.test(start) ? start.replace(/\/[^/]*$/, '') || '/' : start;
  });
  const [listing, setListing] = useState<DirectoryListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // A directory was listed: a failure after it is no reason to go home
  const listed = useRef(false);
  const folders = kind === 'folder';

  useEffect(() => {
    let current = true;
    setError(null);
    setSelected(null);
    api.listFiles(dir, kind).then(
      (result) => {
        if (current) {
          listed.current = true;
          setListing(result);
        }
      },
      (e: unknown) => {
        if (current) {
          setError(e instanceof Error ? e.message : String(e));
          // A start that is gone: its parent, or home
          if (!listed.current && dir !== '~') {
            setDir(folders && dir.lastIndexOf('/') > 0 ? dir.replace(/\/[^/]*$/, '') : '~');
          }
        }
      },
    );
    return () => {
      current = false;
    };
  }, [dir, kind, folders]);

  const join = (name: string) => `${listing!.dir.replace(/\/$/, '')}/${name}`;
  const chosen = folders ? (listing?.dir ?? null) : selected;

  return {
    dir: listing?.dir ?? dir,
    entries: listing?.entries ?? null,
    error,
    // Of an entry
    join,
    enter: (name: string) => setDir(join(name)),
    // null: there is none, or not known yet
    up: listing?.parent ? () => setDir(listing.parent!) : null,
    selected,
    select: setSelected,
    chosen,
  };
}
