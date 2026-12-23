// A message as ros2 topic echo prints it, YAML-like, its nested messages and
// lists of them folding: fields by name, lists of numbers on a line, what the
// server cut off counted.

import { memo } from 'react';

import { ArrowRightIcon } from '../../icons.tsx';
import { messageRows, useFolds } from './message_rows.ts';

const INDENT_PX = 14;

export const MessageView = memo(function MessageView({ message }: { message: unknown }) {
  const { folded, toggle } = useFolds();
  if (message === undefined) {
    return <p className="mon-muted">No such field in the message</p>;
  }
  return (
    <div className="mon-msg" role="tree">
      {messageRows(message, folded).map((row) => (
        <div
          key={row.path}
          className={`mon-msg-row${row.open !== null ? ' folds' : ''}`}
          style={{ paddingLeft: row.depth * INDENT_PX + (row.open === null ? 16 : 0) }}
          role="treeitem"
          aria-expanded={row.open ?? undefined}
          onClick={row.open !== null ? () => toggle(row.path) : undefined}
        >
          {row.open !== null && (
            <span className="mon-msg-fold" aria-hidden="true">
              <ArrowRightIcon width={11} height={11} />
            </span>
          )}
          {row.note ? (
            <span className="mon-msg-note">{row.note}</span>
          ) : (
            <>
              {row.item ? (
                <span className="mon-msg-index">- [{row.label}]</span>
              ) : (
                row.label && <span className="mon-msg-key">{row.label}:</span>
              )}
              {row.value && <span className={`mon-msg-value ${row.value.kind}`}>{row.value.text}</span>}
              {row.open === false && <span className="mon-msg-note">…</span>}
            </>
          )}
        </div>
      ))}
    </div>
  );
});
