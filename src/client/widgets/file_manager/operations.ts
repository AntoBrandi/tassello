// What a file manager does to the robot's files: made, renamed, moved, copied,
// deleted, downloaded, uploaded, their permissions changed; asking first where
// something would be lost, and saying what was done.

import { useRef, useState } from 'react';

import type { FsConflict, FsEntry, FsListing, FsOperation, FsResult } from '../../../shared/file_manager.ts';
import type { Upload } from '../../api.ts';
import { notify } from '../../notifications.tsx';
import { useApi, useTarget } from '../../target.tsx';
import { announce, clip, clippedEntries, useClipped } from './entry_clipboard.ts';
import { copyText, errorMessage, startDownload } from './folders.ts';
import { baseName, counted, freeName, isWithin, items, joinPath, listNames, parentOf, takenNames } from './model.ts';
import { isDirty, type Tab } from './session.ts';
import type { UploadProgress } from './status.ts';

// Entries cut, copied or dragged on another robot: not pasted here. Those of
// another ROS domain of the robot are, its files being the same.
export const ELSEWHERE = 'they are on another robot: download them, and upload them here';

// What is asked of the user, in the viewer's own dialogs
export interface Questions {
  confirm(options: { title: string; message?: string; confirmLabel?: string; danger?: boolean }): Promise<boolean>;
  prompt(options: { title: string; label: string; initial?: string; confirmLabel?: string }): Promise<string | null>;
}

type Choice = Exclude<FsConflict, 'ask'>;

export interface ConflictQuestion {
  names: string[];
  folder: string;
  // What is done: moved, copied, uploaded
  verb: string;
  resolve: (choice: Choice | null) => void;
}

export function conflictTexts({ names, folder, verb }: ConflictQuestion) {
  const one = names.length === 1;
  const choices: { value: Choice; label: string; help: string }[] = [
    { value: 'replace', label: 'Replace', help: `what is there is deleted${one ? '' : ', folders with all they hold'}` },
    { value: 'keep-both', label: 'Keep both', help: `the new ${one ? 'one gets' : 'ones get'} a number after the name, “name (2).ext”` },
    { value: 'skip', label: 'Skip', help: `${one ? 'it is' : 'they are'} not ${verb}` },
  ];
  return {
    title: one ? `${names[0]} exists already` : `${names.length} names are taken`,
    // There is …, in …
    message: { there: one ? 'There is' : 'There are', names: listNames(names), folder: baseName(folder), end: ` already, where ${one ? 'it is' : 'they are'} ${verb}.` },
    choices,
  };
}

// A file to upload: of a browser, or of a phone
export interface Sent {
  // With the folders it is in: maps/house.pgm
  name: string;
  // Bytes
  size: number;
  send: (folder: string, name: string, conflict: FsConflict, onProgress: (sent: number) => void) => Upload;
}

// Its upload stopped by the user
export function isAborted(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError';
}

export interface OperationsOptions {
  // The folder shown, and those read
  folder: string;
  listings: ReadonlyMap<string, FsListing>;
  entries: ReadonlyMap<string, FsEntry>;
  tabs: readonly Tab[];
  readOnly: boolean;
  // Reads the folders again
  refresh: () => void;
  // Entries of the folder: selected, and scrolled to
  show: (paths: string[]) => void;
  opened: (path: string) => void;
}

export function useOperations(options: OperationsOptions, ask: Questions) {
  const { folder, listings, entries, tabs, readOnly, refresh, show, opened } = options;
  const api = useApi();
  const { robot } = useTarget();
  const clipped = useClipped();
  const [conflict, setConflict] = useState<ConflictQuestion | null>(null);
  const [uploads, setUploads] = useState<UploadProgress | null>(null);
  // The folder shown once what was asked is done, not when it was asked
  const folderRef = useRef(folder);
  folderRef.current = folder;

  const askConflict = (names: string[], into: string, verb: string) =>
    new Promise<Choice | null>((resolve) =>
      setConflict({
        names,
        folder: into,
        verb,
        resolve: (choice) => {
          setConflict(null);
          resolve(choice);
        },
      }),
    );

  const operate = async (operation: FsOperation): Promise<FsResult | null> => {
    try {
      return await api.fs.operate(operation);
    } catch (e) {
      notify(errorMessage(e), 'error');
      return null;
    } finally {
      refresh();
    }
  };

  const transfer = async (op: 'move' | 'copy', paths: string[], to: string): Promise<void> => {
    // Moved where they are: nothing to do
    const sources = paths.filter((path) => op === 'copy' || parentOf(path) !== to);
    if (readOnly || sources.length === 0) {
      return;
    }
    let choice: FsConflict = 'ask';
    let result = await operate({ op, paths: sources, to, conflict: choice });
    if (result && result.conflicts.length > 0) {
      const answer = await askConflict(result.conflicts, to, op === 'move' ? 'moved' : 'copied');
      if (!answer) {
        return;
      }
      choice = answer;
      result = await operate({ op, paths: sources, to, conflict: choice });
    }
    if (!result || result.paths.length === 0) {
      return;
    }
    const made = result.paths;
    if (op === 'move') {
      for (const source of sources) {
        const target = joinPath(to, baseName(source));
        if (made.includes(target)) {
          announce(robot, { type: 'moved', from: source, to: target });
        }
      }
    }
    const from = parentOf(sources[0]);
    const together = from !== null && sources.every((source) => parentOf(source) === from);
    const undo =
      together && choice !== 'replace'
        ? {
            label: 'Undo',
            run: () => void (op === 'move' ? transfer('move', made, from) : remove(made, false)),
          }
        : undefined;
    notify(`${op === 'move' ? 'Moved' : 'Copied'} ${listNames(made.map(baseName), 2)} into ${baseName(to)}`, 'info', undo);
    showIn(to, made);
  };

  const showIn = (into: string, paths: string[]) => {
    if (into === folderRef.current && paths.length > 0) {
      show(paths);
    }
  };

  const remove = async (paths: string[], asking = true): Promise<void> => {
    if (readOnly || paths.length === 0) {
      return;
    }
    const one = paths.length === 1;
    const folders = paths.filter((path) => entries.get(path)?.kind === 'dir').length;
    const unsaved = tabs.filter((tab) => isDirty(tab) && paths.some((path) => isWithin(tab.path, path))).length;
    if (
      asking &&
      !(await ask.confirm({
        title: one ? `Delete ${baseName(paths[0])}?` : `Delete ${items(paths.length)}?`,
        message:
          `${one ? 'It is' : `${listNames(paths.map(baseName), 5)} are`} deleted for good: there is no trash` +
          (folders > 0 ? `, and ${one ? 'the folder goes with all it holds' : 'folders go with all they hold'}` : '') +
          '.' +
          (unsaved > 0 ? ` ${counted(unsaved, 'file')} open here ${unsaved === 1 ? 'has' : 'have'} changes not saved.` : ''),
        confirmLabel: 'Delete',
        danger: true,
      }))
    ) {
      return;
    }
    const result = await operate({ op: 'delete', paths });
    if (result) {
      announce(robot, { type: 'deleted', paths });
      show([]);
      notify(`Deleted ${listNames(paths.map(baseName), 2)}`);
    }
  };

  // null: not after all
  const rename = async (path: string, name: string | null) => {
    if (!name || name === baseName(path) || readOnly) {
      return;
    }
    if (name.includes('/')) {
      notify('A name has no /: move it with Cut and Paste instead', 'error');
      return;
    }
    const result = await operate({ op: 'rename', path, name });
    if (result) {
      const target = result.paths[0];
      announce(robot, { type: 'moved', from: path, to: target });
      show([target]);
    }
  };

  const make = async (kind: 'mkdir' | 'create') => {
    if (readOnly || !folder) {
      return;
    }
    const answer = await ask.prompt({
      title: kind === 'mkdir' ? 'New folder' : 'New file',
      label: 'Its name',
      initial: freeName(listings.get(folder)?.entries ?? [], kind === 'mkdir' ? 'New folder' : 'untitled.txt'),
      confirmLabel: 'Make it',
    });
    const name = answer?.trim();
    if (!name) {
      return;
    }
    if (name.includes('/')) {
      notify('A name has no /', 'error');
      return;
    }
    const path = joinPath(folder, name);
    const result = await operate({ op: kind, path });
    if (result) {
      show([path]);
      if (kind === 'create') {
        opened(path);
      }
    }
  };

  const download = (paths: string[]) => {
    if (paths.length === 0) {
      return;
    }
    const parent = parentOf(paths[0]);
    if (!paths.every((path) => parentOf(path) === parent)) {
      notify('Download entries of one folder at a time', 'error');
      return;
    }
    // Folders, and several entries, as a .tar.gz: the server names it, but a
    // phone asks by which name to keep it
    const name = baseName(paths.length === 1 ? paths[0] : (parent ?? '/'));
    const packed = paths.length > 1 || entries.get(paths[0])?.kind === 'dir' || paths[0] === folder;
    startDownload(api.fs.downloadUrl(paths), packed ? `${name === '/' ? 'root' : name}.tar.gz` : name);
  };

  const upload = async (files: Sent[], into: string) => {
    if (readOnly || files.length === 0) {
      return;
    }
    if (uploads) {
      notify('Uploading already: wait for it, or cancel it', 'error');
      return;
    }
    // Of a folder not shown, read for its names
    const known = listings.get(into)?.entries ?? (await api.fs.list(into).catch(() => undefined))?.entries;
    const tops = [...new Set(files.map(({ name }) => name.split('/')[0]))];
    const taken = takenNames(known, tops);
    let choice: FsConflict = 'ask';
    // The folders dropped kept apart under a new name, keeping both
    const renamed = new Map<string, string>();
    if (taken.length > 0) {
      const answer = await askConflict(taken, into, 'uploaded');
      if (!answer) {
        return;
      }
      choice = answer;
      if (answer === 'keep-both') {
        for (const top of taken) {
          if (files.some(({ name }) => name.startsWith(`${top}/`))) {
            renamed.set(top, freeName(known ?? [], top));
          }
        }
      }
    }
    const total = files.reduce((sum, { size }) => sum + size, 0);
    let sentBefore = 0;
    let cancelled = false;
    let current: Upload | null = null;
    const abort = () => {
      cancelled = true;
      current?.abort();
    };
    const made: string[] = [];
    let skipped = 0;
    let failed: string | null = null;
    for (let index = 0; index < files.length && !cancelled; index++) {
      const { send, size, name: dropped } = files[index];
      const [top, ...rest] = dropped.split('/');
      const name = rest.length > 0 && renamed.has(top) ? [renamed.get(top)!, ...rest].join('/') : dropped;
      setUploads({ name: baseName(name), index, count: files.length, sent: sentBefore, total, abort });
      const sent = sentBefore;
      current = send(into, name, choice, (bytes) => setUploads((shown) => shown && { ...shown, sent: sent + bytes }));
      try {
        const result = await current.result;
        made.push(...result.paths);
        skipped += result.conflicts.length;
      } catch (e) {
        if (!isAborted(e)) {
          failed = `${baseName(name)}: ${errorMessage(e)}`;
          break;
        }
        cancelled = true;
      }
      sentBefore += size;
    }
    setUploads(null);
    refresh();
    if (failed) {
      notify(`Upload stopped at ${failed}`, 'error');
    } else if (cancelled) {
      notify(`Upload cancelled: ${made.length} of ${counted(files.length, 'file')} uploaded`);
    } else {
      notify(`Uploaded ${counted(made.length, 'file')} into ${baseName(into)}${skipped > 0 ? `, ${skipped} skipped` : ''}`);
    }
    const within = into === '/' ? '' : into;
    showIn(into, [...new Set(made.map((path) => `${within}/${path.slice(within.length).split('/').filter(Boolean)[0]}`))]);
  };

  const paste = (into: string) => {
    const held = clippedEntries();
    if (!held || readOnly) {
      return;
    }
    if (held.robot !== robot) {
      notify(`Cannot paste the entries ${held.cut ? 'cut' : 'copied'}: ${ELSEWHERE}`, 'error');
      return;
    }
    if (held.cut) {
      clip(null);
    }
    void transfer(held.cut ? 'move' : 'copy', held.paths, into);
  };

  const copyEntries = (paths: string[], cut: boolean) => {
    if (paths.length === 0 || (cut && readOnly)) {
      return;
    }
    clip({ robot, paths, cut });
    // For a terminal, too
    copyText(paths.join('\n')).catch(() => {});
    notify(`${cut ? 'Cut' : 'Copied'} ${listNames(paths.map(baseName), 2)}: paste ${paths.length === 1 ? 'it' : 'them'} into a folder`);
  };

  const copyPath = (path: string) =>
    copyText(path).then(
      () => notify(`Copied ${path}`),
      (e: unknown) => notify(`Could not copy the path: ${errorMessage(e)}`, 'error'),
    );

  return {
    conflict,
    uploads,
    clipped,
    transfer,
    remove,
    rename,
    make,
    changeMode: async (path: string, mode: number) => void (await operate({ op: 'chmod', path, mode })),
    download,
    upload,
    paste,
    copyEntries,
    copyPath,
  };
}
