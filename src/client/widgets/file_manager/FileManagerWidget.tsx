// The file manager: the robot's files, as GNOME's Files shows them and in
// the behavior tree editor's look. A folder's entries a row each, folders
// unfolded in place; the places (home, the ROS workspaces, bookmarks, the
// disks and their free space) beside them; an entry's details (its
// permissions changed there); an overview of the disks and of what takes a
// folder's space. Entries are made, renamed in place, cut, copied and pasted,
// moved and copied by dragging them onto folders (Ctrl: copied), deleted,
// downloaded (folders as .tar.gz), uploaded by dropping files and folders
// onto the widget. Text files open in tabs, edited as gedit does (see
// TextEditor.tsx), images (PGM maps too) shown.
//
// What it does is in file_manager.ts: here, how the page shows it, with a
// mouse and a keyboard.

import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';

import { useDialogs } from '../../dialogs.tsx';
import { FileBrowser } from '../../editor/FileInput.tsx';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  DownloadIcon,
  FolderPlusIcon,
  InfoIcon,
  MoreIcon,
  PieChartIcon,
  RedoIcon,
  SaveIcon,
  SearchIcon,
  SidebarIcon,
  UndoIcon,
  UploadIcon,
  WrapIcon,
} from '../../icons.tsx';
import { notify } from '../../notifications.tsx';
import { useApi } from '../../target.tsx';
import { readDisksNow, useDisks } from '../disks.ts';
import { defineWidget, type WidgetProps } from '../types.ts';
import { Details } from './Details.tsx';
import { isRead } from './documents.ts';
import { fileManager, useFileManager, type FileManagerConfig, type MenuActions } from './file_manager.ts';
import { FileList, type ListHandlers } from './FileList.tsx';
import { droppedFiles, errorMessage } from './folders.ts';
import { crumbs, displayPath, isWithin, parentOf, rowRange, typedPath } from './model.ts';
import { ELSEWHERE, type Sent } from './operations.ts';
import { Overview } from './Overview.tsx';
import { ConflictDialog, ContextMenu, SaveAsDialog, type MenuItem } from './parts.tsx';
import { isDirty, unsavedFiles } from './session.ts';
import { Sidebar } from './Sidebar.tsx';
import { banners } from './status.ts';
import { StatusLine } from './StatusLine.tsx';
import { ImageView, TabStrip } from './Tabs.tsx';
import { TextEditor, type TextEditorHandle } from './TextEditor.tsx';

// Narrower than this, the places cover the files, and start closed
const NARROW_PX = 620;
// Of the details (.bt-details), with their margin: beside the files when
// these keep this much room
const DETAILS_PX = 316;
const BESIDE_DETAILS_PX = 420;
// Of the entries dragged from a file manager: their robot and paths
const DRAG_TYPE = 'application/x-tassello-files';
// Typing a name's first letters goes to it: within this
const TYPE_AHEAD_MS = 800;
// Of a path's folders shown, at most: the first and the last ones; on
// narrow widgets the last one
const MAX_CRUMBS = 5;
const NARROW_CRUMBS_PX = 520;

// A page leaving with changes not saved asks first
let guarding = false;
function guardUnload(): void {
  if (!guarding) {
    guarding = true;
    window.addEventListener('beforeunload', (event) => {
      if (unsavedFiles()) {
        event.preventDefault();
      }
    });
  }
}

function FileManagerWidget({ config, instance, panelId }: WidgetProps<FileManagerConfig>) {
  const api = useApi();
  const dialogs = useDialogs();
  const files = useFileManager(config, `${panelId}/${instance.id}`, dialogs);
  const { activeTab, dispatch, entries, folder, home, listing, offline, readOnly, robot, rows, selected, setSelected, state, view, setView } = files;
  const { above, anchor, focus, go, now, openEntry, setAnchor, setFocus, setReveal, show } = files;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean | null>(null);
  const [wrap, setWrap] = useState(config.wrap);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [droppingHere, setDroppingHere] = useState(false);
  const [address, setAddress] = useState<string | null>(null);
  const [imageSize, setImageSize] = useState('');
  const [width, setWidth] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<TextEditorHandle>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const uploadFolderRef = useRef<HTMLInputElement>(null);
  const pointer = useRef('mouse');
  const dragged = useRef<string[] | null>(null);
  const typeAhead = useRef({ text: '', at: 0 });

  useEffect(guardUnload, []);
  useEffect(() => setWrap(config.wrap), [config.wrap]);
  useEffect(() => setRenaming(null), [folder]);

  useEffect(() => {
    const element = rootRef.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const narrow = width > 0 && width < NARROW_PX;
  const filesShown = activeTab === null;
  const showSidebar = sidebarOpen ?? !narrow;
  const selectedPaths = [...selected];

  // Read while shown: in the sidebar, or the overview
  const { disks } = useDisks((showSidebar || view === 'overview') && !files.confine);

  const cut = useMemo(
    () => new Set(files.clipped?.cut && files.clipped.robot === robot ? files.clipped.paths : []),
    [files.clipped, robot],
  );

  // The keys the list's again, or the editor's
  const focusView = () =>
    requestAnimationFrame(() =>
      (rootRef.current?.querySelector<HTMLElement>('.fm-list, .fm-area') ?? rootRef.current)?.focus({ preventScroll: true }),
    );

  const openDetails = () => setDetailsOpen(true);
  const open = (path: string) => openEntry(path, openDetails);

  const rename = (path: string, name: string | null) => {
    setRenaming(null);
    focusView();
    void files.rename(path, name);
  };

  const upload = (chosen: { file: File; name: string }[], into: string) =>
    files.upload(
      chosen.map(({ file, name }): Sent => ({
        name,
        size: file.size,
        send: (to, as, conflict, onProgress) => api.fs.upload(to, as, file, conflict, onProgress),
      })),
      into,
    );

  // ── The menus ──

  const actions: MenuActions = {
    rename: setRenaming,
    // Of the folder: shown and hidden
    details: (paths) => setDetailsOpen((shown) => paths.length > 0 || !shown),
    chooseFiles: () => uploadRef.current?.click(),
    chooseFolder: () => uploadFolderRef.current?.click(),
    selectAll: () => setSelected(new Set(files.paths)),
  };

  const entryMenu = (path: string): MenuItem[] => {
    if (selected.has(path)) {
      return files.entryMenu(selectedPaths, actions);
    }
    setSelected(new Set([path]));
    setAnchor(path);
    setFocus(path);
    return files.entryMenu([path], actions);
  };

  const openMenu = (x: number, y: number, list: MenuItem[]) => setMenu({ x, y, items: list });

  // ── The list's events ──

  const latestHandlers = useRef<ListHandlers>(null!);
  // The same for every render, for the rows to be drawn again only when
  // they change
  const handlers = useMemo((): ListHandlers => {
    const latest = <K extends keyof ListHandlers>(name: K) =>
      ((...args: unknown[]) => (latestHandlers.current[name] as (...a: unknown[]) => void)(...args)) as ListHandlers[K];
    return {
      onPointer: latest('onPointer'),
      onClick: latest('onClick'),
      onOpen: latest('onOpen'),
      onFold: latest('onFold'),
      onMenu: latest('onMenu'),
      onRename: latest('onRename'),
      onDragStart: latest('onDragStart'),
      onDragEnd: latest('onDragEnd'),
      onDragOver: latest('onDragOver'),
      onDrop: latest('onDrop'),
      onKeyDown: latest('onKeyDown'),
    };
  }, []);
  latestHandlers.current = {
    onPointer: (type) => {
      pointer.current = type;
    },
    onClick: (path, event: MouseEvent) => {
      if (!path) {
        setSelected(new Set());
        setFocus(null);
        return;
      }
      // A tap opens, as phones do; with a selection, it adds to it
      if (pointer.current === 'touch' && selected.size === 0) {
        open(path);
        return;
      }
      setFocus(path);
      if (event.shiftKey) {
        setSelected(new Set(rowRange(rows, anchor ?? path, path)));
        return;
      }
      setAnchor(path);
      if (event.ctrlKey || event.metaKey || (pointer.current === 'touch' && selected.size > 0)) {
        setSelected((current) => {
          const next = new Set(current);
          if (!next.delete(path)) {
            next.add(path);
          }
          return next;
        });
      } else {
        setSelected(new Set([path]));
      }
    },
    onOpen: open,
    onFold: (path, open) => dispatch({ type: 'fold', folder: path, open }),
    onMenu: (path, x, y) => openMenu(x, y, path ? entryMenu(path) : files.folderMenu(actions)),
    onRename: rename,
    onDragStart: (path, event: DragEvent) => {
      const paths = selected.has(path) ? [...selected] : [path];
      if (!selected.has(path)) {
        setSelected(new Set([path]));
        setAnchor(path);
      }
      dragged.current = paths;
      event.dataTransfer.effectAllowed = readOnly ? 'copy' : 'copyMove';
      event.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ robot, paths }));
      event.dataTransfer.setData('text/plain', paths.join('\n'));
      const entry = entries.get(path);
      // Chrome downloads a file dragged out of the page
      if (paths.length === 1 && entry?.kind === 'file') {
        event.dataTransfer.setData('DownloadURL', `application/octet-stream:${entry.name}:${new URL(api.fs.downloadUrl([path]), location.href).href}`);
      }
    },
    onDragEnd: () => {
      dragged.current = null;
      setDropTarget(null);
      setDroppingHere(false);
    },
    onDragOver: (into, event: DragEvent) => dragOver(into, event),
    onDrop: (into, event: DragEvent) => drop(into, event),
    onKeyDown: (event, page) => listKey(event, page),
  };

  const dragOver = (into: string | null, event: DragEvent) => {
    const types = event.dataTransfer.types;
    const ours = types.includes(DRAG_TYPE);
    if (readOnly || (!ours && !types.includes('Files')) || !folder) {
      return;
    }
    const target = into ?? folder;
    event.stopPropagation();
    // Not into themselves
    if (ours && dragged.current?.some((path) => isWithin(target, path))) {
      setDropTarget(null);
      setDroppingHere(false);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = ours && !event.ctrlKey ? 'move' : 'copy';
    setDropTarget(into);
    setDroppingHere(into === null);
  };

  const drop = (into: string | null, event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setDropTarget(null);
    setDroppingHere(false);
    const target = into ?? folder;
    if (!target || readOnly) {
      return;
    }
    const ours = event.dataTransfer.getData(DRAG_TYPE);
    if (ours) {
      const from = JSON.parse(ours) as { robot: string; paths: string[] };
      if (from.robot !== robot) {
        notify(`Cannot ${event.ctrlKey ? 'copy' : 'move'} the entries dragged: ${ELSEWHERE}`, 'error');
        return;
      }
      void files.transfer(event.ctrlKey ? 'copy' : 'move', from.paths, target);
    } else if (event.dataTransfer.types.includes('Files')) {
      droppedFiles(event.dataTransfer).then(
        (dropped) => void upload(dropped, target),
        (e: unknown) => notify(`Cannot read what was dropped: ${errorMessage(e)}`, 'error'),
      );
    }
  };

  const listKey = (event: KeyboardEvent<HTMLDivElement>, page: number) => {
    if (renaming) {
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key;
    const entryRows = rows.filter((row) => row.type === 'entry');
    const index = focus ? entryRows.findIndex((row) => row.path === focus) : -1;
    const row = entryRows[index];
    const run = (action: () => void) => {
      event.preventDefault();
      action();
    };
    const moveTo = (next: number) => {
      if (entryRows.length === 0) {
        return;
      }
      const path = entryRows[Math.min(entryRows.length - 1, Math.max(0, next))].path;
      setFocus(path);
      if (event.shiftKey) {
        setSelected(new Set(rowRange(rows, anchor ?? path, path)));
      } else if (!mod) {
        setSelected(new Set([path]));
        setAnchor(path);
      }
      setReveal((current) => ({ path, seq: (current?.seq ?? 0) + 1 }));
    };
    if (event.altKey && key.startsWith('Arrow')) {
      // The widget's: back, forward, up
      return;
    } else if (event.altKey && key === 'Enter') {
      run(() => setDetailsOpen(true));
    } else if (key === 'ArrowDown') {
      run(() => moveTo(index + 1));
    } else if (key === 'ArrowUp') {
      run(() => moveTo(index < 0 ? 0 : index - 1));
    } else if (key === 'PageDown') {
      run(() => moveTo(index + page));
    } else if (key === 'PageUp') {
      run(() => moveTo(index - page));
    } else if (key === 'Home') {
      run(() => moveTo(0));
    } else if (key === 'End') {
      run(() => moveTo(entryRows.length - 1));
    } else if (key === 'ArrowRight' && row?.type === 'entry' && row.open !== null) {
      run(() => (row.open ? moveTo(index + 1) : dispatch({ type: 'fold', folder: row.path, open: true })));
    } else if (key === 'ArrowLeft' && row?.type === 'entry') {
      run(() => {
        if (row.open) {
          dispatch({ type: 'fold', folder: row.path, open: false });
        } else if (row.depth > 0) {
          moveTo(entryRows.findIndex((other) => other.path === parentOf(row.path)));
        }
      });
    } else if (key === 'Enter') {
      run(() => {
        const chosen = selected.size > 0 ? [...selected] : focus ? [focus] : [];
        // Several: the files open, the first folder gone into
        const folders = chosen.filter((path) => entries.get(path)?.kind === 'dir');
        chosen.filter((path) => entries.get(path)?.kind !== 'dir').forEach(open);
        if (folders.length > 0 && chosen.length === folders.length) {
          open(folders[0]);
        }
      });
    } else if (key === 'Backspace') {
      run(() => above && go(above));
    } else if (key === 'Delete') {
      run(() => void files.remove(selectedPaths));
    } else if (key === 'F2') {
      run(() => !readOnly && (focus ?? selectedPaths[0]) && setRenaming(focus ?? selectedPaths[0]));
    } else if (key === 'Escape') {
      run(() => (selected.size > 0 ? setSelected(new Set()) : setDetailsOpen(false)));
    } else if (key === ' ' && focus) {
      run(() =>
        setSelected((current) => {
          const next = new Set(current);
          if (!next.delete(focus)) {
            next.add(focus);
          }
          return next;
        }),
      );
    } else if (mod && key.toLowerCase() === 'a') {
      run(() => actions.selectAll());
    } else if (mod && key.toLowerCase() === 'c') {
      run(() => files.copyEntries(selectedPaths, false));
    } else if (mod && key.toLowerCase() === 'x') {
      run(() => files.copyEntries(selectedPaths, true));
    } else if (mod && key.toLowerCase() === 'v') {
      run(() => files.paste(folder));
    } else if (mod && key.toLowerCase() === 'h') {
      run(() => files.setShowHidden((on) => !on));
    } else if (key.length === 1 && !mod && !event.altKey) {
      // The first name starting with what is typed
      const at = Date.now();
      const typed = (at - typeAhead.current.at < TYPE_AHEAD_MS ? typeAhead.current.text : '') + key.toLowerCase();
      typeAhead.current = { text: typed, at };
      const found = entryRows.findIndex((other, position) => position >= (typed.length > 1 ? Math.max(0, index) : index + 1) && other.type === 'entry' && other.entry.name.toLowerCase().startsWith(typed));
      const wrapped = found >= 0 ? found : entryRows.findIndex((other) => other.type === 'entry' && other.entry.name.toLowerCase().startsWith(typed));
      if (wrapped >= 0) {
        run(() => moveTo(wrapped));
      }
    }
  };

  // ── The files open ──

  const textTab = activeTab?.kind === 'text' ? activeTab : null;
  useEffect(() => setImageSize(''), [activeTab?.id]);

  const goToLine = async () => {
    const line = isRead(textTab) ? await files.askLine(textTab) : null;
    if (line !== null) {
      editorRef.current?.goToLine(line);
    }
  };

  // ── The view ──

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (textTab && mod && key === 's') {
      event.preventDefault();
      void files.save(textTab);
    } else if (filesShown && mod && key === 'f' && !(event.target as HTMLElement).closest('input, textarea')) {
      event.preventDefault();
      filterRef.current?.focus();
    } else if (filesShown && mod && key === 'l') {
      event.preventDefault();
      setAddress(displayPath(folder, home));
    } else if (filesShown && event.altKey && !(event.target as HTMLElement).closest('input, textarea')) {
      const step = { arrowup: () => above && go(above), arrowleft: () => dispatch({ type: 'back' }), arrowright: () => dispatch({ type: 'forward' }) }[key];
      if (step) {
        event.preventDefault();
        step();
      }
    }
  };

  let content;
  if (activeTab?.kind === 'image') {
    content = <ImageView path={activeTab.path} reads={activeTab.reads} onSize={setImageSize} />;
  } else if (textTab) {
    if (!isRead(textTab)) {
      content = (
        <div className={`widget-message${textTab.error ? ' error' : ''} fm-empty`}>
          <p>{textTab.error ?? 'Reading…'}</p>
          {textTab.error && (
            <div className="fm-empty-actions">
              <button type="button" className="button" onClick={() => files.download([textTab.path])}>
                Download it
              </button>{' '}
              <button type="button" className="button" onClick={() => dispatch({ type: 'close', id: textTab.id })}>
                Close
              </button>
            </div>
          )}
        </div>
      );
    } else {
      content = (
        <TextEditor
          key={textTab.id}
          ref={editorRef}
          tab={textTab}
          wrap={wrap}
          readOnly={readOnly}
          dispatch={dispatch}
          onSave={() => void files.save(textTab)}
          onGoToLine={() => void goToLine()}
        />
      );
    }
  } else if (view === 'overview' && folder) {
    content = (
      <Overview
        folder={folder}
        home={home}
        disks={files.confine ? null : disks}
        now={now}
        onGo={(target) => {
          setView('list');
          go(target);
        }}
        onReveal={files.showEntry}
        onRefreshDisks={() => readDisksNow(api.base)}
      />
    );
  } else {
    const empty = files.error ? (
      <>
        <p>{files.error}</p>
        {above && (
          <button type="button" className="button" onClick={() => go(above)}>
            Go up
          </button>
        )}{' '}
        {!folder && home && (
          <button type="button" className="button" onClick={() => go(home)}>
            Go home
          </button>
        )}
      </>
    ) : (
      files.emptyText({ hidden: ' (Ctrl+H)', empty: ': drop files here to upload them' })
    );
    content = (
      <div ref={listRef} className="fm-files">
        <FileList
          rows={rows}
          version={folder}
          selected={selected}
          focus={focus}
          cut={cut}
          dropTarget={dropTarget}
          droppingHere={droppingHere}
          renaming={renaming}
          sort={files.sort}
          now={now}
          empty={empty}
          reveal={files.reveal}
          handlers={handlers}
          onSort={files.sortBy}
        />
      </div>
    );
  }

  const mainWidth = width - (showSidebar && !narrow ? 240 : 0);
  const detailsShown = filesShown && detailsOpen && folder !== '';
  const beside = detailsShown && mainWidth - DETAILS_PX >= BESIDE_DETAILS_PX;

  // The path of the folder, or of the file shown, its folders clickable
  const pathOf = activeTab ? activeTab.path : folder;
  const allCrumbs = pathOf ? crumbs(pathOf, home, files.confinedTo ?? '/') : [];
  // Deep: the first, and the last ones; those between typed
  const most = width > 0 && width < NARROW_CRUMBS_PX ? 2 : MAX_CRUMBS;
  const pathCrumbs: { name: string; path: string | null }[] =
    allCrumbs.length <= most
      ? allCrumbs
      : most === 2
        ? [{ name: '…', path: null }, allCrumbs[allCrumbs.length - 1]]
        : [allCrumbs[0], { name: '…', path: null }, ...allCrumbs.slice(-(most - 2))];
  const addressBar =
    address !== null ? (
      <form
        className="fm-address"
        onSubmit={(e) => {
          e.preventDefault();
          setAddress(null);
          focusView();
          void files.goTyped(address, openDetails);
        }}
      >
        <input
          value={address}
          autoFocus
          spellCheck={false}
          aria-label="Go to the folder"
          onChange={(e) => setAddress(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setAddress(null);
              focusView();
            }
          }}
          onBlur={() => setAddress(null)}
        />
      </form>
    ) : (
      <div
        className="fm-crumbs bt-path"
        title="Click to type a path (Ctrl+L)"
        onClick={(e) => e.target === e.currentTarget && filesShown && setAddress(displayPath(folder, home))}
      >
        {pathCrumbs.map((crumb, index) => {
          const isLast = index === pathCrumbs.length - 1;
          const { path } = crumb;
          if (path === null) {
            return (
              <button key="…" type="button" title={displayPath(pathOf, home)} onClick={() => setAddress(displayPath(activeTab ? (parentOf(pathOf) ?? '/') : folder, home))}>
                …
              </button>
            );
          }
          return (
            <button
              key={path}
              type="button"
              className={`${isLast ? 'current' : ''}${dropTarget === path ? ' drop-into' : ''}`}
              title={displayPath(path, home)}
              onClick={() => (isLast && activeTab ? undefined : isLast ? setAddress(displayPath(folder, home)) : go(path))}
              onDragOver={(e) => dragOver(path, e)}
              onDrop={(e) => drop(path, e)}
            >
              {crumb.name}
            </button>
          );
        })}
      </div>
    );

  const toolbarMenu = (event: MouseEvent<HTMLButtonElement>, list: MenuItem[]) => {
    const box = event.currentTarget.getBoundingClientRect();
    openMenu(box.left, box.bottom + 4, list);
  };

  let toolbar;
  if (textTab) {
    const dirty = isDirty(textTab);
    toolbar = (
      <>
        <button
          type="button"
          className={`button bte-save${dirty ? ' primary' : ''}`}
          disabled={!files.canSave(textTab)}
          title={textTab.readOnly ? `${textTab.readOnly}: Save as…` : 'Save (Ctrl+S)'}
          onClick={() => void files.save(textTab)}
        >
          <SaveIcon width={16} height={16} />
          <span className="bte-save-label">Save</span>
        </button>
        <button type="button" className="overlay-button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={textTab.history.past.length === 0} onClick={() => dispatch({ type: 'undo', id: textTab.id })}>
          <UndoIcon width={17} height={17} />
        </button>
        <button type="button" className="overlay-button" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={textTab.history.future.length === 0} onClick={() => dispatch({ type: 'redo', id: textTab.id })}>
          <RedoIcon width={17} height={17} />
        </button>
        <span className="overlay-separator" />
        <button type="button" className="overlay-button" title="Find and replace (Ctrl+F, Ctrl+H)" aria-label="Find" disabled={textTab.text === null} onClick={() => editorRef.current?.find(false)}>
          <SearchIcon width={17} height={17} />
        </button>
        <button type="button" className="overlay-button bte-wide" aria-pressed={wrap} title="Wrap long lines" aria-label="Wrap long lines" onClick={() => setWrap((on) => !on)}>
          <WrapIcon width={17} height={17} />
        </button>
        {addressBar}
        <button
          type="button"
          className="overlay-button"
          aria-label="File"
          title="File"
          onClick={(e) =>
            toolbarMenu(e, [
              { label: wrap ? 'Do not wrap the lines' : 'Wrap long lines', run: () => setWrap((on) => !on), narrow: true },
              { label: 'Save as…', disabled: textTab.text === null || readOnly, run: () => files.setSaveAs(textTab.id) },
              { label: 'Download', run: () => files.download([textTab.path]) },
              { label: 'Go to line…', keys: 'Ctrl+I', disabled: textTab.text === null, run: () => void goToLine() },
              { label: dirty ? 'Discard the changes' : 'Read it again', danger: dirty, run: () => void files.reload(textTab) },
              ...files.tabMenu(textTab),
            ])
          }
        >
          <MoreIcon width={17} height={17} />
        </button>
      </>
    );
  } else if (activeTab) {
    toolbar = (
      <>
        {addressBar}
        <button type="button" className="overlay-button" title="Download" aria-label="Download" onClick={() => files.download([activeTab.path])}>
          <DownloadIcon width={17} height={17} />
        </button>
        <button
          type="button"
          className="overlay-button"
          aria-label="Image"
          title="Image"
          onClick={(e) =>
            toolbarMenu(e, [
              { label: 'Open as text', run: () => dispatch({ type: 'open', path: activeTab.path, kind: 'text' }) },
              ...files.tabMenu(activeTab),
            ])
          }
        >
          <MoreIcon width={17} height={17} />
        </button>
      </>
    );
  } else {
    toolbar = (
      <>
        <button type="button" className="overlay-button" title="Back (Alt+←)" aria-label="Back" disabled={state.back.length === 0} onClick={() => dispatch({ type: 'back' })}>
          <ArrowLeftIcon width={17} height={17} />
        </button>
        <button type="button" className="overlay-button bte-wide" title="Forward (Alt+→)" aria-label="Forward" disabled={state.forward.length === 0} onClick={() => dispatch({ type: 'forward' })}>
          <ArrowRightIcon width={17} height={17} />
        </button>
        <button
          type="button"
          className={`overlay-button${above && dropTarget === above ? ' drop-into' : ''}`}
          title="Up (Alt+↑)"
          aria-label="Up"
          disabled={!above}
          onClick={() => above && go(above)}
          onDragOver={(e) => above && dragOver(above, e)}
          onDrop={(e) => above && drop(above, e)}
        >
          <ArrowUpIcon width={17} height={17} />
        </button>
        {addressBar}
        <label className="fm-search fm-filter" title="Only the names containing these words (Ctrl+F)">
          <SearchIcon width={14} height={14} />
          <input
            ref={filterRef}
            type="search"
            value={files.filterText}
            placeholder="Filter…"
            aria-label="Only the names containing"
            spellCheck={false}
            onChange={(e) => {
              files.setFilterText(e.target.value);
              setView('list');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                files.setFilterText('');
                listRef.current?.querySelector<HTMLElement>('.fm-list')?.focus();
              } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
                e.preventDefault();
                listRef.current?.querySelector<HTMLElement>('.fm-list')?.focus();
                const first = rows.find((row) => row.type === 'entry');
                if (first) {
                  show([first.path]);
                  if (e.key === 'Enter' && rows.filter((row) => row.type === 'entry').length === 1) {
                    open(first.path);
                  }
                }
              }
            }}
          />
        </label>
        {!readOnly && (
          <>
            <button type="button" className="overlay-button bte-wide" title="New folder" aria-label="New folder" disabled={!folder} onClick={() => void files.make('mkdir')}>
              <FolderPlusIcon width={17} height={17} />
            </button>
            <button type="button" className="overlay-button bte-wide" title="Upload files (or drop them here)" aria-label="Upload files" disabled={!folder || files.uploads !== null} onClick={() => uploadRef.current?.click()}>
              <UploadIcon width={17} height={17} />
            </button>
          </>
        )}
        <span className="overlay-separator bte-wide" />
        <button type="button" className="overlay-button bte-wide" aria-pressed={view === 'overview'} title="What takes the space: the disks, this folder" aria-label="What takes the space" disabled={!folder} onClick={() => setView(view === 'overview' ? 'list' : 'overview')}>
          <PieChartIcon width={17} height={17} />
        </button>
        <button type="button" className="overlay-button bte-wide" aria-pressed={detailsOpen} title="Details (Alt+Enter)" aria-label="Details" disabled={!folder} onClick={() => setDetailsOpen((on) => !on)}>
          <InfoIcon width={17} height={17} />
        </button>
        <button type="button" className="overlay-button" aria-label="Folder" title="Folder" disabled={!folder} onClick={(e) => toolbarMenu(e, files.folderMenu(actions, true))}>
          <MoreIcon width={17} height={17} />
        </button>
      </>
    );
  }

  return (
    <div
      ref={rootRef}
      className="bt bte fm"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDropTarget(null);
          setDroppingHere(false);
        }
      }}
    >
      {banners({ tab: activeTab, listing: view === 'list' ? listing : null, offline }).map((banner) => (
        <div key={banner.text} className={`bt-banner ${banner.tone} bte-banner`} title={banner.text}>
          <span>{banner.text}</span>
          {banner.actions?.map((action) => (
            <button key={action.label} type="button" className="link-button" onClick={() => dispatch(action.does)}>
              {action.label}
            </button>
          ))}
        </div>
      ))}
      <div className="bte-toolbar fm-toolbar" role="toolbar" aria-label="Files">
        <button type="button" className="overlay-button" aria-pressed={showSidebar} title="The places" aria-label="The places" onClick={() => setSidebarOpen(!showSidebar)}>
          <SidebarIcon width={17} height={17} />
        </button>
        {toolbar}
      </div>
      {state.tabs.length > 0 && (
        <TabStrip
          tabs={state.tabs}
          active={state.active}
          folder={folder}
          home={home}
          onActivate={(id) => dispatch({ type: 'activate', id })}
          onClose={(tab) => void files.close(tab)}
        />
      )}
      <div className={`bte-body fm-body${narrow ? ' narrow' : ''}`}>
        {showSidebar && (
          <Sidebar
            places={files.places}
            disks={files.confine ? null : disks}
            folder={pathOf}
            dropTarget={dropTarget}
            canBookmark={files.canBookmark}
            onGo={(target) => {
              dispatch({ type: 'activate', id: null });
              go(target);
              if (narrow) {
                setSidebarOpen(false);
              }
            }}
            onBookmark={files.bookmark}
            onRemoveBookmark={files.removeBookmark}
            onDragOver={(target, e) => dragOver(target, e)}
            onDrop={(target, e) => drop(target, e)}
            onClose={() => setSidebarOpen(false)}
          />
        )}
        <div className={`bt-main fm-main${beside ? ' beside' : ''}`}>
          {content}
          {detailsShown && (
            <Details
              paths={selectedPaths}
              folder={folder}
              entries={entries}
              version={listing?.version ?? ''}
              home={home}
              readOnly={readOnly}
              now={now}
              actions={{
                onOpen: files.openDetailed,
                onGo: go,
                onDownload: files.download,
                onRename: (path) => {
                  setView('list');
                  setRenaming(path);
                },
                onMove: (paths, copy) => files.setPicker({ paths, copy }),
                onDelete: (paths) => void files.remove(paths),
                onChmod: files.changeMode,
              }}
              onClose={() => setDetailsOpen(false)}
            />
          )}
        </div>
      </div>
      <StatusLine
        uploads={files.uploads}
        textTab={textTab}
        saving={textTab !== null && files.saving === textTab.id}
        image={activeTab?.kind === 'image' ? { path: activeTab.path, size: imageSize } : null}
        folder={{
          path: folder,
          listing,
          error: files.error,
          offline,
          shown: files.paths.length,
          showHidden: files.showHidden,
          selected: selected.size,
          entries: selectedPaths.flatMap((path) => entries.get(path) ?? []),
        }}
        readOnly={readOnly}
        onSettings={(settings) => textTab && dispatch({ type: 'settings', id: textTab.id, ...settings })}
      />
      <input
        ref={uploadRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const chosen = [...(e.target.files ?? [])].map((file) => ({ file, name: file.name }));
          e.target.value = '';
          void upload(chosen, folder);
        }}
      />
      <input
        ref={(input) => {
          uploadFolderRef.current = input;
          // A folder chosen, with all it holds: not in React's types
          input?.setAttribute('webkitdirectory', '');
        }}
        type="file"
        hidden
        onChange={(e) => {
          const chosen = [...(e.target.files ?? [])].map((file) => ({ file, name: file.webkitRelativePath || file.name }));
          e.target.value = '';
          void upload(chosen, folder);
        }}
      />
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
      {files.conflict && <ConflictDialog question={files.conflict} />}
      {files.picker && (
        <FileBrowser
          kind="folder"
          start={folder || '~'}
          onChoose={(target) => {
            const { paths, copy } = files.picker!;
            files.setPicker(null);
            void files.transfer(copy ? 'copy' : 'move', paths, typedPath(target, '/', home));
          }}
          onClose={() => files.setPicker(null)}
        />
      )}
      {isRead(textTab) && files.saveAs === textTab.id && (
        <SaveAsDialog
          tab={textTab}
          home={home}
          onSaved={(saved) => {
            files.setSaveAs(null);
            dispatch(saved);
            files.refresh();
          }}
          onClose={() => files.setSaveAs(null)}
        />
      )}
    </div>
  );
}

export const fileManagerWidget = defineWidget<FileManagerConfig>({ ...fileManager, component: FileManagerWidget });
