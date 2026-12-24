// The file manager's status line, as the behavior tree editor's: of the
// folder shown, its entries, those selected and the space left on its disk;
// of a text file, whether it is saved, the caret's line and column, and its
// highlighting, indentation and line ends, switched there; of an image, its
// size; or how far an upload is, to cancel it.

import { useMemo } from 'react';

import { isRead, type ReadTab } from './documents.ts';
import { LANGUAGES, type Language } from './highlight.ts';
import { baseName } from './model.ts';
import type { TextTab } from './session.ts';
import {
  caretText,
  folderStatus,
  INDENTS,
  spaceLeft,
  textStatus,
  uploadStatus,
  type FolderShown,
  type Status,
  type UploadProgress,
} from './status.ts';
import type { Eol, Indent } from './text_edit.ts';

function TextTools({
  tab,
  readOnly,
  onSettings,
}: {
  tab: ReadTab;
  readOnly: boolean;
  onSettings: (settings: { language?: Language; indent?: Indent; eol?: Eol }) => void;
}) {
  const caret = useMemo(() => caretText(tab), [tab.text, tab.selection]);
  return (
    <span className="fm-status-tools">
      <span className="fm-status-caret">{caret}</span>
      <select
        className="fm-status-select"
        aria-label="Highlighting"
        value={tab.language}
        onChange={(e) => onSettings({ language: e.target.value as Language })}
      >
        {LANGUAGES.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      <select
        className="fm-status-select"
        aria-label="Indentation"
        value={String(tab.indent)}
        onChange={(e) => onSettings({ indent: (e.target.value === 'tab' ? 'tab' : Number(e.target.value)) as Indent })}
      >
        {INDENTS.map(({ value, label }) => (
          <option key={value} value={String(value)}>
            {label}
          </option>
        ))}
      </select>
      <select
        className="fm-status-select"
        aria-label="Line ends"
        value={tab.eol}
        disabled={readOnly}
        onChange={(e) => onSettings({ eol: e.target.value === '\r\n' ? '\r\n' : '\n' })}
      >
        <option value={'\n'}>LF</option>
        <option value={'\r\n'}>CRLF</option>
      </select>
    </span>
  );
}

export function StatusLine({
  uploads,
  textTab,
  saving,
  image,
  folder,
  readOnly,
  onSettings,
}: {
  uploads: UploadProgress | null;
  // The tab shown, a text file's or an image's (with its size, once known)
  textTab: TextTab | null;
  saving: boolean;
  image: { path: string; size: string } | null;
  // Else the files
  folder: FolderShown;
  readOnly: boolean;
  onSettings: (settings: { language?: Language; indent?: Indent; eol?: Eol }) => void;
}) {
  let status: Status;
  let extra = null;
  if (uploads) {
    status = uploadStatus(uploads);
    extra = (
      <button type="button" className="link-button fm-status-action" onClick={uploads.abort}>
        Cancel
      </button>
    );
  } else if (textTab) {
    status = textStatus(textTab, saving);
    if (isRead(textTab)) {
      extra = <TextTools tab={textTab} readOnly={readOnly} onSettings={onSettings} />;
    }
  } else if (image) {
    status = { text: `${baseName(image.path)}${image.size ? ` · ${image.size}` : ''}`, tone: 'idle', title: image.path };
  } else {
    status = folderStatus(folder);
    const space = folder.error ? null : spaceLeft(folder.listing);
    if (space) {
      extra = (
        <span className={`fm-status-space ${space.tone}`} title={space.title}>
          {space.text}
        </span>
      );
    }
  }

  return (
    <div className={`bt-status ${status.tone}`} title={status.title ?? status.text}>
      <span className="bt-dot" aria-hidden="true" />
      <span className="bt-status-text">{status.text}</span>
      {extra}
    </div>
  );
}
