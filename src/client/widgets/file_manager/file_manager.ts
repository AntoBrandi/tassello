// The file manager, the page's and the phones': its settings, the folder it
// shows and where it goes from there, what is selected, the files open, and
// the menus of what can be done.
//
// The server reads and changes the files, as its user (src/server/
// file_manager.ts); the folders shown are read again every few seconds, and
// the files open too: a save never overwrites changes made on the robot
// since the file was read.

import { useEffect, useMemo, useReducer, useRef, useState } from 'react';

import type { FsEntry, FsListing } from '../../../shared/file_manager.ts';
import { scopedKey } from '../../../shared/robots.ts';
import { FolderIcon } from '../../icons.tsx';
import type { MenuItem } from '../../menu.ts';
import { notify } from '../../notifications.tsx';
import { useApi, useTarget } from '../../target.tsx';
import type { WidgetBase } from '../types.ts';
import { openLabel } from './details.ts';
import { useDocuments } from './documents.ts';
import { follow } from './entry_clipboard.ts';
import { errorMessage, useListings } from './folders.ts';
import { buildRows, displayPath, fileType, isWithin, parentOf, typedPath, type Sort, type SortKey } from './model.ts';
import { useOperations, type Questions } from './operations.ts';
import { usePlaces } from './places.ts';
import { initialState, reduce, sessions, type Tab } from './session.ts';

export interface FileManagerConfig {
  folder: string;
  bookmarks: string;
  showHidden: boolean;
  confine: boolean;
  readOnly: boolean;
  wrap: boolean;
}

// Folders unfolded read at once, at most
const MAX_UNFOLDED = 12;

function useNow(periodMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), periodMs);
    return () => clearInterval(timer);
  }, [periodMs]);
  return now;
}

// What the menus open, each viewer in its own way
export interface MenuActions {
  // The name typed
  rename: (path: string) => void;
  details: (paths: string[]) => void;
  chooseFiles: () => void;
  // Not on phones, which choose files only
  chooseFolder?: () => void;
  selectAll: () => void;
}

// id: of the widget, in its panel
export function useFileManager(config: FileManagerConfig, id: string, ask: Questions) {
  const api = useApi();
  const target = useTarget();
  const { robot } = target;
  // Its session and bookmarks, by robot: this server's under the key of before
  const sessionKey = scopedKey(id, target, 'robot');
  const start = config.folder.trim() || '~';
  const [session] = useState(() => {
    const kept = sessions.get(sessionKey);
    return kept?.config === start ? kept : { config: start, state: initialState(start) };
  });
  const [state, dispatch] = useReducer(reduce, session.state);
  const startedFrom = useRef(session.config);
  const { readOnly } = config;

  const [root, setRoot] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // Of the keyboard, and where a range selected starts
  const [anchor, setAnchor] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  // To scroll to, once
  const [reveal, setReveal] = useState<{ path: string; seq: number } | null>(null);
  const [sort, setSort] = useState<Sort>({ key: 'name', descending: false });
  const [filterText, setFilterText] = useState('');
  const [showHidden, setShowHidden] = useState(config.showHidden);
  const [view, setView] = useState<'list' | 'overview'>('list');
  // Where to move or copy the entries, being chosen
  const [picker, setPicker] = useState<{ paths: string[]; copy: boolean } | null>(null);
  // The text file being saved elsewhere, by its tab
  const [saveAs, setSaveAs] = useState<number | null>(null);
  const now = useNow(30_000);
  // To select once its folder is shown
  const pendingSelect = useRef<string | null>(null);
  // Selected before they are listed: made, renamed, moved here just now
  const awaited = useRef<{ paths: string[]; listing: FsListing | null }>({ paths: [], listing: null });

  useEffect(() => follow(robot, dispatch), [robot]);

  useEffect(() => {
    sessions.set(sessionKey, { config: startedFrom.current, state });
  }, [sessionKey, state]);

  // The widget's folder changed (edit mode): it, afresh
  useEffect(() => {
    if (start !== startedFrom.current) {
      startedFrom.current = start;
      dispatch({ type: 'go', folder: start });
    }
  }, [start]);

  useEffect(() => setShowHidden(config.showHidden), [config.showHidden]);

  // A folder named as typed: ~/maps, package://my_robot/maps
  useEffect(() => {
    if (state.folder.startsWith('/')) {
      setStartError(null);
      return;
    }
    let current = true;
    api.fs.list(state.folder).then(
      (listing) => current && listing && dispatch({ type: 'resolved', from: state.folder, folder: listing.path }),
      (e: unknown) => current && setStartError(errorMessage(e)),
    );
    return () => {
      current = false;
    };
  }, [api, state.folder]);

  // The folder the widget stays in
  useEffect(() => {
    if (!config.confine) {
      setRoot(null);
      return;
    }
    if (start.startsWith('/')) {
      setRoot(typedPath(start, '/', ''));
      return;
    }
    api.fs.list(start).then(
      (listing) => listing && setRoot(listing.path),
      () => setRoot(null),
    );
  }, [api, config.confine, start]);

  const folder = state.folder.startsWith('/') ? state.folder : '';
  const activeTab = state.tabs.find((tab) => tab.id === state.active) ?? null;
  const confinedTo = config.confine ? root : null;
  const { home, places, canBookmark, bookmark, removeBookmark } = usePlaces({
    sessionKey,
    start,
    bookmarks: config.bookmarks,
    folder,
    root: confinedTo,
  });

  // The folders read: the one shown, and those unfolded under it
  const wanted = useMemo(
    () => (folder ? [folder, ...[...state.expanded].filter((path) => path !== folder && isWithin(path, folder)).slice(0, MAX_UNFOLDED)] : []),
    [folder, state.expanded],
  );
  const { listings, errors, offline, refresh } = useListings(wanted);
  const listing = listings.get(folder) ?? null;
  const listingRef = useRef(listing);
  listingRef.current = listing;

  const filter = useMemo(() => ({ hidden: showHidden, text: filterText }), [showHidden, filterText]);
  const rows = useMemo(
    () => (listing ? buildRows(folder, listings, errors, state.expanded, sort, filter) : []),
    [listing, folder, listings, errors, state.expanded, sort, filter],
  );
  const entries = useMemo(() => {
    const byPath = new Map<string, FsEntry>();
    for (const row of rows) {
      if (row.type === 'entry') {
        byPath.set(row.path, row.entry);
      }
    }
    return byPath;
  }, [rows]);

  const show = (paths: string[]) => {
    const [path = null] = paths;
    awaited.current = { paths, listing: listingRef.current };
    setSelected(new Set(paths));
    setAnchor(path);
    setFocus(path);
    if (path) {
      setReveal((current) => ({ path, seq: (current?.seq ?? 0) + 1 }));
    }
  };

  // Another folder: nothing selected, but what was asked for
  useEffect(() => {
    setFilterText('');
    const pending = pendingSelect.current;
    pendingSelect.current = null;
    show(pending && parentOf(pending) === folder ? [pending] : []);
  }, [folder]);

  // What is selected and gone: no longer
  useEffect(() => {
    if (!listing) {
      return;
    }
    const { paths: made, listing: before } = awaited.current;
    setSelected((current) => {
      const kept = [...current].filter((path) => entries.has(path) || (listing === before && made.includes(path)));
      return kept.length === current.size ? current : new Set(kept);
    });
  }, [entries, listing]);

  const go = (path: string) => {
    if (confinedTo !== null && !isWithin(path, confinedTo)) {
      notify(`This widget stays in ${displayPath(confinedTo, home)}`, 'error');
      return;
    }
    dispatch({ type: 'go', folder: path });
  };

  // An entry shown: its folder, it selected
  const showEntry = (path: string) => {
    const parent = parentOf(path);
    if (!parent) {
      return;
    }
    setView('list');
    if (parent === folder) {
      dispatch({ type: 'activate', id: null });
      show([path]);
    } else {
      pendingSelect.current = path;
      go(parent);
    }
  };

  // details: of what is neither a text nor an image
  const openEntry = (
    path: string,
    details: (path: string) => void,
    entry: Pick<FsEntry, 'name' | 'kind' | 'bag' | 'mode'> | undefined = entries.get(path),
  ) => {
    if (!entry) {
      return;
    }
    const type = fileType(entry);
    if (entry.kind === 'dir') {
      go(path);
    } else if (type === 'image' || type === 'text') {
      dispatch({ type: 'open', path, kind: type });
    } else {
      show([path]);
      details(path);
    }
  };

  const operations = useOperations(
    {
      folder,
      listings,
      entries,
      tabs: state.tabs,
      readOnly,
      refresh,
      show: (paths) => {
        setView('list');
        show(paths);
      },
      opened: (path) => dispatch({ type: 'open', path, kind: 'text' }),
    },
    ask,
  );
  const documents = useDocuments({ state, dispatch, readOnly, refresh }, ask);
  const { clipped, copyEntries, copyPath, download, make, paste, remove, transfer } = operations;

  const parent = folder ? parentOf(folder) : null;
  const above = parent !== null && (confinedTo === null || isWithin(parent, confinedTo)) ? parent : null;

  // Of entries selected, or of the one pressed
  const entryMenu = (targets: string[], actions: MenuActions): MenuItem[] => {
    const one = targets.length === 1;
    const [path] = targets;
    const entry = one ? entries.get(path) : undefined;
    const list: MenuItem[] = [];
    if (entry) {
      list.push({ label: openLabel(entry, 'Details'), run: () => openEntry(path, () => actions.details([path])) });
      if (entry.kind === 'file' && fileType(entry) !== 'text') {
        list.push({ label: 'Open as text', run: () => dispatch({ type: 'open', path, kind: 'text' }) });
      }
    }
    list.push({ label: entry?.kind === 'dir' ? 'Download as .tar.gz' : 'Download', run: () => download(targets) });
    if (!readOnly) {
      list.push(
        { label: 'Cut', keys: 'Ctrl+X', run: () => copyEntries(targets, true), separated: true },
        { label: 'Copy', keys: 'Ctrl+C', run: () => copyEntries(targets, false) },
      );
      if (entry?.kind === 'dir' && clipped) {
        list.push({ label: 'Paste into it', run: () => paste(path) });
      }
      list.push(
        { label: 'Duplicate', run: () => void transfer('copy', targets, parentOf(path) ?? '/') },
        { label: 'Move to…', run: () => setPicker({ paths: targets, copy: false }) },
        { label: 'Copy to…', run: () => setPicker({ paths: targets, copy: true }) },
      );
      if (one) {
        list.push({ label: 'Rename', keys: 'F2', run: () => actions.rename(path), separated: true });
      }
    }
    if (one) {
      list.push({ label: 'Copy the path', run: () => void copyPath(path), separated: readOnly });
    }
    list.push({ label: 'Details', keys: 'Alt+Enter', run: () => actions.details(targets) });
    if (!readOnly) {
      list.push({ label: 'Delete', keys: 'Delete', danger: true, separated: true, run: () => void remove(targets) });
    }
    return list;
  };

  // Of the folder shown. narrow: those a toolbar has when it has room for them
  const folderMenu = (actions: MenuActions, narrow = false): MenuItem[] => [
    ...(readOnly
      ? []
      : [
          { label: 'New folder…', run: () => void make('mkdir'), narrow },
          { label: 'New file…', run: () => void make('create') },
          { label: 'Upload files…', run: actions.chooseFiles, narrow },
          ...(actions.chooseFolder ? [{ label: 'Upload a folder…', run: actions.chooseFolder }] : []),
          { label: 'Paste', keys: 'Ctrl+V', disabled: !clipped, run: () => paste(folder) },
        ]),
    { label: 'Select all', keys: 'Ctrl+A', run: actions.selectAll, separated: !readOnly },
    { label: showHidden ? 'Hide the hidden files' : 'Show the hidden files', keys: 'Ctrl+H', run: () => setShowHidden((on) => !on) },
    { label: 'Read again', run: refresh },
    {
      label: view === 'overview' ? 'Back to the files' : 'What takes the space',
      run: () => setView(view === 'overview' ? 'list' : 'overview'),
      narrow,
      separated: true,
    },
    { label: 'Details', run: () => actions.details([]), narrow },
    { label: 'Download this folder', run: () => download([folder]), separated: true },
    { label: 'Copy its path', run: () => void copyPath(folder) },
    { label: 'Bookmark this folder', disabled: !canBookmark, run: bookmark },
  ];

  // Of a file open, but for what its viewer alone does
  const tabMenu = (tab: Tab): MenuItem[] => [
    { label: 'Show it in its folder', run: () => showEntry(tab.path), separated: true },
    { label: 'Copy its path', run: () => void copyPath(tab.path) },
    { label: 'Close', run: () => void documents.close(tab), separated: true },
  ];

  return {
    ...operations,
    ...documents,
    robot,
    state,
    dispatch,
    readOnly,
    // '' until known
    folder,
    home,
    // Which it stays in; null: goes anywhere
    confinedTo,
    // The disks are not shown to one that stays in its folder
    confine: config.confine,
    places,
    canBookmark,
    bookmark,
    removeBookmark,
    activeTab,
    listing,
    error: folder ? (errors.get(folder) ?? null) : startError,
    offline,
    refresh,
    rows,
    // Of the folder's own rows
    paths: rows.flatMap((row) => (row.type === 'entry' && row.depth === 0 ? [row.path] : [])),
    entries,
    selected,
    setSelected,
    anchor,
    setAnchor,
    focus,
    setFocus,
    reveal,
    setReveal,
    show,
    sort,
    // By it, or, by it already, the other way round
    sortBy: (key: SortKey) =>
      setSort((current) => ({ key, descending: current.key === key ? !current.descending : key !== 'name' })),
    filterText,
    setFilterText,
    showHidden,
    setShowHidden,
    view,
    setView,
    picker,
    setPicker,
    saveAs,
    setSaveAs,
    now,
    // The folder above, null: none it can go to
    above,
    go,
    showEntry,
    openEntry,
    // From its details: what is neither a text nor an image, as text
    openDetailed: (path: string) => openEntry(path, () => dispatch({ type: 'open', path, kind: 'text' })),
    // A path typed: its folder shown, or the file opened in its folder
    goTyped: async (typed: string, details: (path: string) => void) => {
      try {
        const found = await api.fs.details(typedPath(typed, folder || '/', home));
        if (found.kind === 'dir') {
          go(found.path);
        } else {
          showEntry(found.path);
          openEntry(found.path, details, found);
        }
      } catch (e) {
        notify(errorMessage(e), 'error');
      }
    },
    entryMenu,
    folderMenu,
    tabMenu,
    // What an empty list says; how to see what is hidden, and to fill it
    emptyText: (hints: { hidden: string; empty: string }) =>
      !listing
        ? offline
          ? 'Cannot reach the robot'
          : 'Reading…'
        : filterText
          ? `No name contains “${filterText}”`
          : listing.entries.length > 0
            ? `Only hidden files: ${listing.entries.length.toLocaleString()}${hints.hidden}`
            : readOnly
              ? 'Empty folder'
              : `Empty folder${hints.empty}`,
  };
}

export type FileManager = ReturnType<typeof useFileManager>;

export const fileManager: WidgetBase<FileManagerConfig> = {
  type: 'file-manager',
  name: 'File Manager',
  description: 'The robot’s files: browse, upload, download, rename, move and delete them, see what fills the disks, and edit text files.',
  icon: FolderIcon,
  defaultSize: { w: 10, h: 7 },
  minSize: { w: 4, h: 4 },
  roomy: true,
  properties: [
    {
      key: 'folder',
      label: 'Folder',
      kind: 'string',
      default: '~',
      placeholder: '~/maps',
      help: 'Where it opens: /…, ~/… or package://<package>/…',
    },
    {
      key: 'bookmarks',
      label: 'Bookmarks',
      kind: 'text',
      default: '',
      placeholder: '~/ros2_ws/src\n~/maps\n/var/log',
      help: 'Folders among its places, one a line. Its places also bookmark folders, in this browser',
    },
    {
      key: 'confine',
      label: 'Stay in the folder',
      kind: 'boolean',
      default: false,
      help: 'Its folder and those under it only, e.g. a widget for the maps. Not a protection: see Security in the README',
    },
    {
      key: 'readOnly',
      label: 'Read only',
      kind: 'boolean',
      default: false,
      help: 'Browses and downloads, changes nothing. Not a protection either',
    },
    {
      key: 'showHidden',
      label: 'Show the hidden files',
      kind: 'boolean',
      default: false,
      help: 'Those whose name starts with a dot. Ctrl+H shows and hides them',
    },
    {
      key: 'wrap',
      label: 'Wrap long lines in the editor',
      kind: 'boolean',
      default: false,
      help: 'Its toolbar switches it. Wrapped, the text is not highlighted',
    },
  ],
};
