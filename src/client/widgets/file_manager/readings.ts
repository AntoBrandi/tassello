// What the file manager reads of the robot when asked: an entry's details, a
// folder's size, what takes its space.

import { useEffect, useState } from 'react';

import type { FsAnalysis, FsDetails } from '../../../shared/file_manager.ts';
import { useApi, useTarget } from '../../target.tsx';
import { errorMessage } from './folders.ts';
import { counted, formatSize } from './model.ts';

// path: null for none. version: of its folder's listing, read again when it
// changes
export function useDetails(path: string | null, version: string) {
  const api = useApi();
  const [details, setDetails] = useState<FsDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) {
      return;
    }
    let current = true;
    api.fs.details(path).then(
      (result) => {
        if (current) {
          setDetails(result);
          setError(null);
        }
      },
      (e: unknown) => {
        if (current) {
          setDetails(null);
          setError(errorMessage(e));
        }
      },
    );
    return () => {
      current = false;
    };
  }, [api, path, version, tick]);

  // Another entry: what was shown goes
  useEffect(() => {
    setDetails(null);
    setError(null);
  }, [path]);

  return { details: details && details.path === path ? details : null, error, refresh: () => setTick((n) => n + 1) };
}

export function useFolderSize(path: string) {
  const api = useApi();
  const [state, setState] = useState<{ busy: boolean; result: FsAnalysis | null; error: string | null }>({
    busy: false,
    result: null,
    error: null,
  });
  useEffect(() => setState({ busy: false, result: null, error: null }), [path]);
  const { busy, result, error } = state;
  return {
    busy,
    error,
    text:
      result &&
      `${result.partial ? 'At least ' : ''}${formatSize(result.size)} in ${counted(result.files, 'file')}, ${counted(result.folders, 'folder')}`,
    // Why not all of it was read
    partial: result?.partial ?? undefined,
    compute: () => {
      setState({ busy: true, result: null, error: null });
      api.fs.analyze(path).then(
        (found) => setState({ busy: false, result: found, error: null }),
        (e: unknown) => setState({ busy: false, result: null, error: errorMessage(e) }),
      );
    },
  };
}

// Kept, by robot and folder: they take long
const analyses = new Map<string, { result: FsAnalysis; at: number }>();

export function useAnalysis(folder: string) {
  const api = useApi();
  const { robot } = useTarget();
  const keyOf = (path: string) => `${robot} ${path}`;
  const [analysis, setAnalysis] = useState(() => analyses.get(keyOf(folder)) ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shownFor, setShownFor] = useState(folder);
  if (shownFor !== folder) {
    setShownFor(folder);
    setAnalysis(analyses.get(keyOf(folder)) ?? null);
    setError(null);
  }
  const analyze = () => {
    setBusy(true);
    setError(null);
    api.fs.analyze(folder).then(
      (result) => {
        const kept = { result, at: Date.now() };
        analyses.set(keyOf(result.path), kept);
        if (result.path === folder) {
          setAnalysis(kept);
        }
        setBusy(false);
      },
      (e: unknown) => {
        setError(errorMessage(e));
        setBusy(false);
      },
    );
  };
  return {
    result: analysis?.result ?? null,
    at: analysis?.at ?? 0,
    busy,
    error,
    analyze,
    label: busy ? 'Analyzing…' : analysis ? 'Analyze again' : 'Analyze this folder',
  };
}
