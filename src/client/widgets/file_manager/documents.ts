// The text files open in a file manager: read, read again as they change on
// the robot, saved without overwriting what changed there, saved elsewhere.

import { useEffect, useRef, useState, type Dispatch } from 'react';

import { ApiError } from '../../api.ts';
import { notify } from '../../notifications.tsx';
import { useApi } from '../../target.tsx';
import { errorMessage, POLL_MS } from './folders.ts';
import { baseName, displayPath, typedPath } from './model.ts';
import type { Questions } from './operations.ts';
import { isDirty, type FileManagerAction, type FileManagerState, type Tab, type TextTab } from './session.ts';
import { lineAt, lineStarts } from './text_edit.ts';

export type ReadTab = TextTab & { text: string };

export function isRead(tab: Tab | null): tab is ReadTab {
  return tab?.kind === 'text' && tab.text !== null;
}

// As the file is written, with its own line ends
function written(tab: ReadTab): string {
  return tab.eol === '\r\n' ? tab.text.replace(/\n/g, '\r\n') : tab.text;
}

export function useDocuments({ state, dispatch, readOnly, refresh }: {
  state: FileManagerState;
  dispatch: Dispatch<FileManagerAction>;
  readOnly: boolean;
  // Reads the folders again
  refresh: () => void;
}, ask: Questions) {
  const api = useApi();
  const [saving, setSaving] = useState<number | null>(null);
  const tabsRef = useRef(state.tabs);
  tabsRef.current = state.tabs;

  // Read when opened, and again when asked
  const requested = useRef(new Set<string>());
  useEffect(() => {
    for (const tab of state.tabs) {
      const key = `${tab.id}:${tab.reads}`;
      if (tab.kind !== 'text' || requested.current.has(key) || (tab.text !== null && tab.reads === 0)) {
        continue;
      }
      requested.current.add(key);
      api.fs.readText(tab.path).then(
        (file) => file && dispatch({ type: 'read', id: tab.id, file }),
        (e: unknown) => dispatch({ type: 'failed', id: tab.id, error: errorMessage(e) }),
      );
    }
  }, [api, state.tabs, dispatch]);

  // Changed on the robot: polled
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      for (const tab of tabsRef.current) {
        if (tab.kind !== 'text' || tab.stamp === null || tab.missing) {
          continue;
        }
        api.fs.readText(tab.path, tab.stamp).then(
          (file) => file && dispatch({ type: 'changed', id: tab.id, file }),
          (e: unknown) => e instanceof ApiError && e.status === 404 && dispatch({ type: 'missing', id: tab.id }),
        );
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [api, dispatch]);

  const save = async (tab: TextTab) => {
    if (!isRead(tab) || saving !== null || !isDirty(tab)) {
      return;
    }
    if (readOnly) {
      notify('This widget is read-only', 'error');
      return;
    }
    if (tab.readOnly && !tab.missing) {
      notify(`${tab.readOnly}: Save as…`, 'error');
      return;
    }
    const { id, path, text } = tab;
    setSaving(id);
    try {
      const result = await api.fs.saveText(path, written(tab), tab.missing ? null : tab.base, tab.missing);
      if (result.conflict) {
        dispatch({ type: 'conflict', id, version: result.version, stamp: result.stamp });
        notify('Not saved: the file changed on the robot since it was read', 'error');
      } else {
        dispatch({ type: 'saved', id, text, version: result.version, stamp: result.stamp });
        notify(`Saved ${baseName(path)}`);
        refresh();
      }
    } catch (e) {
      notify(`Could not save ${path}: ${errorMessage(e)}`, 'error');
    } finally {
      setSaving(null);
    }
  };

  return {
    // The file being saved, by its tab
    saving,
    save,
    canSave: (tab: TextTab) => isDirty(tab) && saving === null && !readOnly && (tab.readOnly === null || tab.missing),
    close: async (tab: Tab) => {
      const lost =
        isDirty(tab) &&
        !(await ask.confirm({
          title: `Close ${baseName(tab.path)}?`,
          message: 'Its changes are not saved.',
          confirmLabel: 'Close it',
          danger: true,
        }));
      if (!lost) {
        dispatch({ type: 'close', id: tab.id });
      }
    },
    // The robot's file again, without the changes
    reload: async (tab: Tab) => {
      if (
        !isDirty(tab) ||
        (await ask.confirm({
          title: 'Discard the changes?',
          message: 'The file is read again from the robot.',
          confirmLabel: 'Discard them',
          danger: true,
        }))
      ) {
        dispatch({ type: 'reload', id: tab.id });
      }
    },
    // From 1, null: none
    askLine: async (tab: ReadTab): Promise<number | null> => {
      const starts = lineStarts(tab.text);
      const answer = await ask.prompt({
        title: 'Go to line',
        label: `Line, 1 to ${starts.length.toLocaleString()}`,
        initial: String(lineAt(starts, tab.selection.end) + 1),
        confirmLabel: 'Go',
      });
      const line = Math.round(Number(answer));
      return answer && Number.isFinite(line) ? Math.min(starts.length, Math.max(1, line)) : null;
    },
  };
}

// Of the "Save as" dialogs: where to save the file's text
export function useSaveAs(tab: ReadTab, home: string, onSaved: (action: FileManagerAction) => void) {
  const api = useApi();
  const [path, setPath] = useState(() => displayPath(tab.path, home));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; exists: boolean } | null>(null);
  const chosen = path.trim();
  return {
    path,
    setPath: (next: string) => {
      setPath(next);
      setError(null);
    },
    // A folder chosen for it
    setFolder: (folder: string) => {
      setPath(`${folder.replace(/\/+$/, '')}/${baseName(chosen) || 'untitled.txt'}`);
      setError(null);
    },
    valid: /^(\/|~\/).*[^/]$/.test(chosen),
    saving,
    // exists: it can replace what is there
    error,
    save: async (replace: boolean) => {
      setSaving(true);
      setError(null);
      try {
        const { version, stamp } = await api.fs.saveText(chosen, written(tab), null, !replace);
        onSaved({ type: 'saved', id: tab.id, text: tab.text, version, stamp, path: typedPath(chosen, '/', home) });
        notify(`Saved as ${chosen}`);
      } catch (e) {
        setError({ message: errorMessage(e), exists: e instanceof ApiError && e.status === 409 });
        setSaving(false);
      }
    },
  };
}
