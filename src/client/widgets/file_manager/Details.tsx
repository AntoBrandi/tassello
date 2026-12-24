// The details of what is selected in the file manager, as the behavior tree
// inspector details a node: an entry's kind, size, times, owner, permissions
// (changed there), link and disk, an image's preview, a folder's size
// computed on demand; of several, their count and size. Or, nothing
// selected, of the folder shown. With what can be done with them.

import { Fragment, useState, type ReactNode } from 'react';

import type { FsDetails, FsEntry } from '../../../shared/file_manager.ts';
import { CloseIcon } from '../../icons.tsx';
import { useApi } from '../../target.tsx';
import {
  areTogether,
  entryFacts,
  openLabel,
  permissionBits,
  PERMISSIONS,
  severalFacts,
  type DetailFact,
} from './details.ts';
import { EntryIcon } from './FileList.tsx';
import { baseName, isViewable, items, typeLabel } from './model.ts';
import { useDetails, useFolderSize } from './readings.ts';

export interface DetailsActions {
  onOpen: (path: string) => void;
  onGo: (folder: string) => void;
  onDownload: (paths: string[]) => void;
  onRename: (path: string) => void;
  onMove: (paths: string[], copy: boolean) => void;
  onDelete: (paths: string[]) => void;
  onChmod: (path: string, mode: number) => Promise<void>;
}

function Permissions({ details, disabled, onChange }: { details: FsDetails; disabled: boolean; onChange: (mode: number) => void }) {
  const bits = permissionBits(details.kind === 'dir');
  return (
    <table className="fm-perms">
      <thead>
        <tr>
          <th />
          {bits.map(({ label }) => (
            <th key={label} scope="col">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {PERMISSIONS.map(({ who, shift }) => (
          <tr key={who}>
            <th scope="row">{who}</th>
            {bits.map(({ label, bit }) => {
              const mask = bit << shift;
              return (
                <td key={label}>
                  <input
                    type="checkbox"
                    aria-label={`${who}: ${label}`}
                    checked={(details.mode & mask) !== 0}
                    disabled={disabled}
                    onChange={() => onChange(details.mode ^ mask)}
                  />
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FolderSize({ path }: { path: string }) {
  const { busy, text, partial, error, compute } = useFolderSize(path);
  return text ? (
    <span title={partial}>{text}</span>
  ) : (
    <span>
      <button type="button" className="link-button fm-inline-button" disabled={busy} onClick={compute}>
        {busy ? 'Computing…' : 'Compute its size'}
      </button>
      {error && <span className="fm-error"> {error}</span>}
    </span>
  );
}

// path: of the entry
function Facts({ facts, path, onGo }: { facts: DetailFact[]; path: string; onGo: (folder: string) => void }) {
  return (
    <dl className="bt-facts">
      {facts.map(({ name, value, note, title, mono, folder, measured }) => (
        <Fragment key={name}>
          <dt>{name}</dt>
          <dd>
            {measured ? (
              <FolderSize path={path} />
            ) : folder ? (
              <button type="button" className="link-button fm-inline-button" onClick={() => onGo(folder)}>
                {value}
              </button>
            ) : mono ? (
              <code>{value}</code>
            ) : (
              <span title={title}>{value}</span>
            )}
            {note && <span className="bt-muted">{note}</span>}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}

export function Details({
  paths,
  folder,
  entries,
  version,
  home,
  readOnly,
  now,
  actions,
  onClose,
}: {
  // Selected; none: the folder shown
  paths: string[];
  folder: string;
  // The selected entries known, by path
  entries: ReadonlyMap<string, FsEntry>;
  // Of the listing: read again when it changes
  version: string;
  home: string;
  readOnly: boolean;
  now: number;
  actions: DetailsActions;
  onClose: () => void;
}) {
  const api = useApi();
  const single = paths.length <= 1 ? (paths[0] ?? folder) : null;
  const { details: shown, error, refresh } = useDetails(single, version);
  const [changing, setChanging] = useState(false);

  let header: ReactNode;
  let body: ReactNode;
  if (!single) {
    const together = areTogether(paths);
    const { where, facts } = severalFacts(paths, entries, home);
    header = (
      <div className="bt-details-title">
        <strong>{items(paths.length)} selected</strong>
        <span>{where}</span>
      </div>
    );
    body = (
      <>
        <Facts facts={facts} path="" onGo={actions.onGo} />
        <div className="fm-details-actions">
          <button type="button" className="button" disabled={!together} onClick={() => actions.onDownload(paths)} title={together ? 'As a .tar.gz' : 'Entries of one folder at a time'}>
            Download
          </button>
          {!readOnly && (
            <>
              <button type="button" className="button" onClick={() => actions.onMove(paths, false)}>
                Move to…
              </button>
              <button type="button" className="button" onClick={() => actions.onMove(paths, true)}>
                Copy to…
              </button>
              <button type="button" className="button danger" onClick={() => actions.onDelete(paths)}>
                Delete
              </button>
            </>
          )}
        </div>
      </>
    );
  } else {
    const entry = shown ?? entries.get(single) ?? null;
    const isFolder = single === folder;
    const name = baseName(single);
    header = (
      <>
        {entry && <EntryIcon entry={entry} size={18} />}
        <div className="bt-details-title">
          <strong title={single}>{name}</strong>
          <span>{entry ? typeLabel(entry) : 'Reading…'}{isFolder ? ', shown' : ''}</span>
        </div>
      </>
    );
    const modeChange = async (mode: number) => {
      setChanging(true);
      await actions.onChmod(single, mode);
      setChanging(false);
      refresh();
    };
    body = (
      <>
        {error && <p className="fm-error">{error}</p>}
        {entry && isViewable(name) && entry.kind === 'file' && (
          <button type="button" className="fm-preview" title="Open it" onClick={() => actions.onOpen(single)}>
            <img src={api.fs.viewUrl(single, `${entry.size}-${entry.modified}`)} alt="" onError={(e) => (e.currentTarget.hidden = true)} />
          </button>
        )}
        {shown && <Facts facts={entryFacts(shown, home, now)} path={single} onGo={actions.onGo} />}
        {shown && shown.kind !== 'other' && (
          <section>
            <h3>Permissions</h3>
            <Permissions details={shown} disabled={readOnly || changing} onChange={(mode) => void modeChange(mode)} />
          </section>
        )}
        {entry && (
          <div className="fm-details-actions">
            {!isFolder && (
              <button type="button" className="button primary" onClick={() => actions.onOpen(single)}>
                {openLabel(entry, 'Open as text')}
              </button>
            )}
            {entry.kind !== 'other' && (
              <button type="button" className="button" onClick={() => actions.onDownload([single])} title={entry.kind === 'dir' ? 'As a .tar.gz' : undefined}>
                Download
              </button>
            )}
            {!readOnly && !isFolder && (
              <>
                <button type="button" className="button" onClick={() => actions.onRename(single)}>
                  Rename
                </button>
                <button type="button" className="button danger" onClick={() => actions.onDelete([single])}>
                  Delete
                </button>
              </>
            )}
          </div>
        )}
      </>
    );
  }

  return (
    <section className="bt-details fm-details" aria-label="Details">
      <header className="bt-details-header">
        {header}
        <button type="button" className="icon-button" aria-label="Close the details" title="Close (Esc)" onClick={onClose}>
          <CloseIcon width={16} height={16} />
        </button>
      </header>
      <div className="bt-details-body">{body}</div>
    </section>
  );
}
