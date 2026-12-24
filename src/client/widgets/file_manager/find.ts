// Searching the text of a file open, and replacing what is found

import { useEffect, useMemo, useState } from 'react';

import { notify } from '../../notifications.tsx';
import type { Match } from './code_view.ts';
import { counted } from './model.ts';
import { findMatches, replaceAll, replacementAt, type SearchOptions, type Selection } from './text_edit.ts';

export interface Find {
  open: boolean;
  replace: boolean;
  query: string;
  replacement: string;
  options: SearchOptions;
}

// Kept across the files: what was searched last
let lastFind: Find = {
  open: false,
  replace: false,
  query: '',
  replacement: '',
  options: { caseSensitive: false, regex: false, wholeWord: false },
};

export const FIND_OPTIONS: { key: keyof SearchOptions; label: string; title: string }[] = [
  { key: 'caseSensitive', label: 'Aa', title: 'Match case' },
  { key: 'wholeWord', label: 'W', title: 'Whole words' },
  { key: 'regex', label: '.*', title: 'Regular expression' },
];

export interface Searched {
  text: string;
  readOnly: boolean;
  // The caret's
  selection: () => Selection;
  // Selects a match, and scrolls to it
  select: (selection: Selection) => void;
  // Scrolls to it only
  reveal: (offset: number) => void;
  // The text changed, in one step to undo
  edit: (text: string, after: Selection) => void;
}

const NONE = { matches: [] as Match[], error: null, capped: false };

export function useFind({ text, readOnly, selection, select, reveal, edit }: Searched) {
  const [find, setFind] = useState<Find>({ ...lastFind, open: false });
  const [current, setCurrent] = useState(-1);
  const { open, query, replacement, options } = find;
  const { matches, error, capped } = useMemo(
    () => (open && query ? findMatches(text, query, options) : NONE),
    [open, query, options, text],
  );

  useEffect(() => {
    lastFind = find;
  }, [find]);

  // The query typed: the first match from the caret
  useEffect(() => {
    if (!open || matches.length === 0) {
      setCurrent(-1);
      return;
    }
    const index = matches.findIndex(([start]) => start >= selection().start);
    const chosen = index < 0 ? 0 : index;
    setCurrent(chosen);
    reveal(matches[chosen][0]);
  }, [query, options, open]);

  // The match after (or before) the caret, selected
  const step = (direction: 1 | -1) => {
    if (matches.length === 0) {
      return;
    }
    const caret = selection();
    let index: number;
    if (current >= 0 && matches[current]?.[0] === caret.start && matches[current][1] === caret.end) {
      index = (current + direction + matches.length) % matches.length;
    } else if (direction > 0) {
      index = matches.findIndex(([start]) => start >= caret.end);
      index = index < 0 ? 0 : index;
    } else {
      index = matches.findLastIndex(([, end]) => end <= caret.start);
      index = index < 0 ? matches.length - 1 : index;
    }
    setCurrent(index);
    select({ start: matches[index][0], end: matches[index][1] });
  };

  return {
    find,
    setFind,
    matches,
    current,
    // Why it cannot be searched for
    error,
    // "3 of 12"
    status: error
      ? 'Invalid'
      : !query
        ? ''
        : matches.length === 0
          ? 'Not found'
          : `${current >= 0 ? `${(current + 1).toLocaleString()} of ` : ''}${matches.length.toLocaleString()}${capped ? '+' : ''}`,
    step,
    // chosen: the text selected, searched for if on one line
    start: (chosen: string, replace: boolean) =>
      setFind({
        ...find,
        open: true,
        replace: replace || (open && find.replace),
        query:
          chosen && !chosen.includes('\n')
            ? options.regex
              ? chosen.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
              : chosen
            : query,
      }),
    stop: () => {
      setFind({ ...find, open: false });
      setCurrent(-1);
    },
    replaceOne: () => {
      const match = matches[current];
      if (!match || readOnly) {
        step(1);
        return;
      }
      const replaced = replacementAt(text, match[0], query, replacement, options);
      if (replaced !== null) {
        const at = match[0] + replaced.length;
        edit(text.slice(0, match[0]) + replaced + text.slice(match[1]), { start: at, end: at });
      }
    },
    replaceEvery: () => {
      if (readOnly) {
        return;
      }
      try {
        const result = replaceAll(text, query, replacement, options);
        if (result.count > 0) {
          const at = Math.min(selection().start, result.text.length);
          edit(result.text, { start: at, end: at });
          notify(`Replaced ${counted(result.count, 'match', 'matches')}`);
        }
      } catch (e) {
        notify(`Not replaced: ${e instanceof Error ? e.message : e}`, 'error');
      }
    },
  };
}

export type Finder = ReturnType<typeof useFind>;
