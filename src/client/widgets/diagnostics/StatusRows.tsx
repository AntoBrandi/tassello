// The statuses of the diagnostics widget, a row each: as a tree, under their
// groups, which fold; or as a list, the worst first. The arrow keys go
// through them, and fold and unfold the groups.

import { memo, useRef, type KeyboardEvent } from 'react';

import { shortCount } from '../logs/model.ts';
import type { StatusRow } from './diagnostics.ts';
import { LevelIcon } from './LevelIcon.tsx';

const INDENT_PX = 16;
// Of a row, as the stylesheet has it: for paging
const ROW_PX = 26;

interface RowProps extends Omit<StatusRow, 'key' | 'problems'> {
  rowKey: string;
  index: number;
  errors: number;
  stale: number;
  warnings: number;
  selected: boolean;
  role: 'treeitem' | 'option';
  onSelect: (key: string | null) => void;
  onFold: (key: string, open: boolean) => void;
}

const Row = memo(function Row({
  index,
  rowKey,
  depth,
  label,
  level,
  message,
  open,
  dim,
  status,
  errors,
  stale,
  warnings,
  selected,
  role,
  onSelect,
  onFold,
}: RowProps) {
  const problems = [
    { level: 'error', count: errors, name: 'in error' },
    { level: 'stale', count: stale, name: 'stale' },
    { level: 'warn', count: warnings, name: 'warning' },
  ].filter(({ count }) => count > 0);
  return (
    <div
      role={role}
      aria-level={role === 'treeitem' ? depth + 1 : undefined}
      aria-expanded={open ?? undefined}
      aria-selected={selected}
      data-row={index}
      className={`diag-row ${level}${selected ? ' selected' : ''}${dim ? ' dim' : ''}`}
      style={{ paddingLeft: 4 + depth * INDENT_PX }}
      title={message ? `${label}: ${message}` : label}
      onClick={() => {
        if (status) {
          onSelect(selected ? null : rowKey);
        } else {
          onSelect(rowKey);
          if (open !== null) {
            onFold(rowKey, open);
          }
        }
      }}
    >
      {open === null ? (
        role === 'treeitem' && <span className="diag-fold" />
      ) : (
        <span
          className="diag-fold"
          aria-hidden="true"
          onClick={(event) => {
            event.stopPropagation();
            onFold(rowKey, open);
          }}
        >
          <svg viewBox="0 0 24 24" width="12" height="12">
            <path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
        </span>
      )}
      <LevelIcon level={level} />
      <span className="diag-label">{label}</span>
      <span className="diag-msg">{message}</span>
      {problems.map(({ level, count, name }) => (
        <span key={level} className={`diag-badge ${level}`} title={`${count} ${name} under it`}>
          {shortCount(count)}
        </span>
      ))}
    </div>
  );
});

export interface StatusRowsProps {
  kind: 'tree' | 'list';
  rows: StatusRow[];
  selected: string | null;
  // What an empty tree or list says
  empty: string;
  onSelect: (key: string | null) => void;
  onFold: (key: string, open: boolean) => void;
}

export function StatusRows({ kind, rows, selected, empty, onSelect, onFold }: StatusRowsProps) {
  const listRef = useRef<HTMLDivElement>(null);

  // The row in sight, scrolling the list only: scrollIntoView would scroll
  // the board to the widget too
  const reveal = (index: number) => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-row="${index}"]`);
    if (!list || !row) {
      return;
    }
    if (row.offsetTop < list.scrollTop) {
      list.scrollTop = row.offsetTop;
    } else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (rows.length === 0) {
      return;
    }
    const current = selected === null ? -1 : rows.findIndex((row) => row.key === selected);
    const row = rows[current] as StatusRow | undefined;
    const page = Math.max(1, Math.floor((listRef.current?.clientHeight ?? 0) / ROW_PX) - 1);
    let next: number;
    switch (event.key) {
      case 'ArrowDown':
        next = current + 1;
        break;
      case 'ArrowUp':
        next = current < 0 ? 0 : current - 1;
        break;
      case 'PageDown':
        next = current + page;
        break;
      case 'PageUp':
        next = current - page;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = rows.length - 1;
        break;
      // Unfolds, then goes to the first under it
      case 'ArrowRight':
        if (row?.open === false) {
          event.preventDefault();
          onFold(row.key, false);
          return;
        }
        if (!row?.open) {
          return;
        }
        next = current + 1;
        break;
      // Folds, then goes to the group above
      case 'ArrowLeft':
        if (row?.open) {
          event.preventDefault();
          onFold(row.key, true);
          return;
        }
        if (!row || row.depth === 0) {
          return;
        }
        next = current - 1;
        while (next > 0 && rows[next].depth >= row.depth) {
          next--;
        }
        break;
      case 'Enter':
      case ' ':
        if (row && row.open !== null) {
          event.preventDefault();
          onFold(row.key, row.open);
        }
        return;
      default:
        return;
    }
    event.preventDefault();
    next = Math.min(rows.length - 1, Math.max(0, next));
    onSelect(rows[next].key);
    reveal(next);
  };

  return (
    <div
      ref={listRef}
      className={`diag-rows ${kind}`}
      role={kind === 'tree' ? 'tree' : 'listbox'}
      aria-label="Statuses"
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      {rows.length > 0 ? (
        rows.map(({ key, problems, ...row }, index) => (
          <Row
            key={key}
            rowKey={key}
            index={index}
            {...row}
            errors={problems?.error ?? 0}
            stale={problems?.stale ?? 0}
            warnings={problems?.warn ?? 0}
            selected={key === selected}
            role={kind === 'tree' ? 'treeitem' : 'option'}
            onSelect={onSelect}
            onFold={onFold}
          />
        ))
      ) : (
        <p className="diag-empty">{empty}</p>
      )}
    </div>
  );
}
