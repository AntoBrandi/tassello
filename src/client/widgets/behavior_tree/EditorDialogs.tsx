// The behavior tree editor's file dialog (Save as, New file) and its XML
// view, where the file is edited as text.

import { useId, useState } from 'react';

import { Modal } from '../../dialogs.tsx';
import { FileBrowser } from '../../editor/FileInput.tsx';
import { FORMATS, useNewFile, useXmlDraft, type NewFileProps } from './editor_files.ts';
import type { XmlDocument } from './xml_document.ts';

// Where to save a file, new or a copy
export function FileDialog(props: NewFileProps) {
  const { mode, onClose } = props;
  const file = useNewFile(props);
  const id = useId();
  const [browsing, setBrowsing] = useState(false);
  return (
    <>
      <Modal title={file.title} onClose={onClose} wide>
        <form
          className="modal-body"
          onSubmit={(e) => {
            e.preventDefault();
            void file.save(false);
          }}
        >
          <div className="field">
            <label className="field-label" htmlFor={id}>
              File on the robot
            </label>
            <div className="bt-record-path">
              <input id={id} value={file.path} spellCheck={false} autoFocus onChange={(e) => file.setPath(e.target.value)} />
              <button type="button" className="button" onClick={() => setBrowsing(true)}>
                Browse…
              </button>
            </div>
            <p className="field-help">An XML file: /…, ~/…</p>
            {file.error && <p className="field-help error">{file.error.message}</p>}
          </div>
          {mode === 'new' && (
            <div className="field">
              <label className="field-label" htmlFor={`${id}-format`}>
                Format
              </label>
              <select id={`${id}-format`} value={file.format} onChange={(e) => file.setFormat(e.target.value as '3' | '4')}>
                {FORMATS.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="modal-actions">
            <button type="button" className="button" onClick={onClose}>
              Cancel
            </button>
            {file.error?.exists && (
              <button type="button" className="button danger" disabled={file.saving} onClick={() => void file.save(true)}>
                Replace it
              </button>
            )}
            <button type="submit" className="button primary" disabled={file.saving || !file.valid}>
              {file.confirmLabel}
            </button>
          </div>
        </form>
      </Modal>
      {browsing && (
        <FileBrowser
          kind="folder"
          start={file.folder}
          onChoose={(folder) => {
            setBrowsing(false);
            file.setFolder(folder);
          }}
          onClose={() => setBrowsing(false)}
        />
      )}
    </>
  );
}

// The file as text: what is typed becomes the document once it is XML again
export function XmlView({ text, onDocument, onDone }: { text: string; onDocument: (document: XmlDocument) => void; onDone: () => void }) {
  const { draft, error, type, done } = useXmlDraft(text, onDocument, onDone);
  return (
    <div className="bte-xml">
      <textarea value={draft} spellCheck={false} aria-label="The file’s XML" onChange={(e) => type(e.target.value)} onBlur={done} />
      {error && <p className="bte-xml-error">{error}</p>}
    </div>
  );
}
