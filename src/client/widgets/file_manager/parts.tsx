// What the file manager's views share: the menus of the entries, the dialog
// asking what to do with the names taken, the "Save as" dialog, and the bars
// of the disks' use.

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { Modal } from '../../dialogs.tsx';
import { FileBrowser } from '../../editor/FileInput.tsx';
import type { MenuItem } from '../../menu.ts';
import { useSaveAs, type ReadTab } from './documents.ts';
import { formatSize, parentOf, usageTone } from './model.ts';
import { conflictTexts, type ConflictQuestion } from './operations.ts';
import type { FileManagerAction } from './session.ts';

export type { MenuItem };

// A menu where the pointer is, kept in the window
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) {
      return;
    }
    const { width, height } = menu.getBoundingClientRect();
    setPlace({
      left: Math.max(4, Math.min(x, window.innerWidth - width - 4)),
      top: Math.max(4, y + height > window.innerHeight - 4 ? y - height : y),
    });
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [x, y]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <>
      <div
        className="menu-backdrop"
        onPointerDown={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={ref}
        className="menu-list fm-menu"
        role="menu"
        style={place}
        onKeyDown={(event) => {
          // Up and down the items
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
            return;
          }
          event.preventDefault();
          const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
        }}
      >
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={`${item.danger ? 'danger' : ''}${item.separated ? ' separated' : ''}${item.narrow ? ' bte-narrow' : ''}`}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.run();
            }}
          >
            <span>{item.label}</span>
            {item.keys && <kbd>{item.keys}</kbd>}
          </button>
        ))}
      </div>
    </>
  );
}

export function ConflictDialog({ question }: { question: ConflictQuestion }) {
  const { title, message, choices } = conflictTexts(question);
  const answer = question.resolve;
  return (
    <Modal title={title} onClose={() => answer(null)}>
      <div className="modal-body">
        <div className="dialog-message">
          {message.there} <strong>{message.names}</strong> in <code>{message.folder}</code>
          {message.end}
          <ul className="fm-choices">
            {choices.map(({ value, label, help }) => (
              <li key={value}>
                <strong>{label}</strong>: {help}
              </li>
            ))}
          </ul>
        </div>
        <div className="modal-actions">
          <button type="button" className="button" onClick={() => answer(null)}>
            Cancel
          </button>
          <button type="button" className="button" onClick={() => answer('skip')}>
            Skip
          </button>
          <button type="button" className="button" onClick={() => answer('keep-both')} autoFocus>
            Keep both
          </button>
          <button type="button" className="button danger" onClick={() => answer('replace')}>
            Replace
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function SaveAsDialog({ tab, home, onSaved, onClose }: {
  tab: ReadTab;
  home: string;
  onSaved: (saved: FileManagerAction) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [browsing, setBrowsing] = useState(false);
  const { path, setPath, setFolder, valid, saving, error, save } = useSaveAs(tab, home, onSaved);
  return (
    <>
      <Modal title="Save as" onClose={onClose} wide>
        <form
          className="modal-body"
          onSubmit={(e) => {
            e.preventDefault();
            void save(false);
          }}
        >
          <div className="field">
            <label className="field-label" htmlFor={id}>
              File on the robot
            </label>
            <div className="bt-record-path">
              <input id={id} value={path} spellCheck={false} autoFocus onChange={(e) => setPath(e.target.value)} />
              <button type="button" className="button" onClick={() => setBrowsing(true)}>
                Browse…
              </button>
            </div>
            <p className="field-help">/…, ~/…: its folder must exist</p>
            {error && <p className="field-help error">{error.message}</p>}
          </div>
          <div className="modal-actions">
            <button type="button" className="button" onClick={onClose}>
              Cancel
            </button>
            {error?.exists && (
              <button type="button" className="button danger" disabled={saving} onClick={() => void save(true)}>
                Replace it
              </button>
            )}
            <button type="submit" className="button primary" disabled={saving || !valid}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </Modal>
      {browsing && (
        <FileBrowser
          kind="folder"
          start={parentOf(path.trim()) ?? '~'}
          onChoose={(folder) => {
            setBrowsing(false);
            setFolder(folder);
          }}
          onClose={() => setBrowsing(false)}
        />
      )}
    </>
  );
}

// A disk's use, coloured as it fills
export function UsageBar({ used, total }: { used: number; total: number }) {
  const share = total > 0 ? Math.min(1, used / total) : 0;
  return (
    <span
      className={`fm-usage ${usageTone(used, total)}`}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      title={`${formatSize(used)} used of ${formatSize(total)}`}
    >
      <span style={{ width: `${share * 100}%` }} />
    </span>
  );
}
