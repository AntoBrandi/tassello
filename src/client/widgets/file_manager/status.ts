// What the file manager says of what it shows: a line below it, of the folder
// (its entries, those selected, the space left on its disk), of a file (is it
// saved) or of an upload; and, above it, what is wrong, with what can be done.

import type { FsEntry, FsListing } from '../../../shared/file_manager.ts';
import { baseName, formatSize, isHidden, items, usageTone } from './model.ts';
import { isDirty, type FileManagerAction, type Tab, type TextTab } from './session.ts';
import { lineAt, lineStarts, type Indent } from './text_edit.ts';

export interface UploadProgress {
  // The file being sent, the how many-th of how many
  name: string;
  index: number;
  count: number;
  // Bytes, of them all
  sent: number;
  total: number;
  abort: () => void;
}

export interface FolderShown {
  path: string;
  listing: FsListing | null;
  error: string | null;
  offline: boolean;
  // The entries shown, those hidden not
  shown: number;
  showHidden: boolean;
  selected: number;
  // Those selected known
  entries: FsEntry[];
}

export interface Status {
  text: string;
  // As the behavior tree editor's
  tone: 'idle' | 'running' | 'success' | 'changed' | 'error';
  // In full
  title?: string;
}

export function uploadStatus({ name, index, count, sent, total }: UploadProgress): Status {
  const share = total > 0 ? Math.round((sent / total) * 100) : 100;
  return { text: `Uploading ${name}${count > 1 ? ` (${index + 1} of ${count})` : ''} · ${share}%`, tone: 'running' };
}

// The file's name first, but where it is shown above already
export function textStatus(tab: TextTab, saving: boolean, named = true): Status {
  const name = baseName(tab.path);
  const say = (state: string) => (named ? `${name} · ${state}` : state[0].toUpperCase() + state.slice(1));
  const status: Status = saving
    ? { text: named ? `Saving ${name}…` : 'Saving…', tone: 'running' }
    : tab.text === null
      ? { text: named ? name : '', tone: tab.error ? 'error' : 'idle' }
      : isDirty(tab)
        ? { text: say('changed'), tone: 'changed' }
        : tab.readOnly
          ? { text: say(`read-only: ${tab.readOnly}`), tone: 'idle' }
          : { text: say('saved'), tone: 'success' };
  return { ...status, title: tab.path };
}

export function folderStatus({ path, listing, error, offline, shown, showHidden, selected, entries }: FolderShown): Status {
  if (error) {
    return { text: error, tone: 'error' };
  }
  if (!listing) {
    return { text: offline ? 'Cannot reach the robot' : 'Reading…', tone: 'idle' };
  }
  const hidden = listing.entries.filter((entry) => isHidden(entry.name)).length;
  const parts = [`${items(shown)}${!showHidden && hidden > 0 ? `, ${hidden} hidden` : ''}`];
  if (selected > 0) {
    const files = entries.filter((entry) => entry.kind === 'file');
    const size = files.reduce((sum, entry) => sum + entry.size, 0);
    parts.push(`${selected.toLocaleString()} selected${files.length > 0 ? `, ${formatSize(size)}` : ''}`);
  }
  if (!listing.writable) {
    parts.push('read-only');
  }
  return { text: parts.join(' · '), tone: 'idle', title: path };
}

// What is left on the folder's disk
export function spaceLeft(listing: FsListing | null): { text: string; title: string; tone: ReturnType<typeof usageTone> } | null {
  const space = listing?.space;
  return space
    ? {
        text: `${formatSize(space.free)} free`,
        title: `${formatSize(space.free)} free of ${formatSize(space.total)} on ${space.mount}`,
        tone: usageTone(space.total - space.free, space.total),
      }
    : null;
}

// Ln 12, Col 3 (40 selected)
export function caretText({ text, selection }: { text: string; selection: TextTab['selection'] }): string {
  const starts = lineStarts(text);
  const line = lineAt(starts, selection.end);
  const selected = Math.abs(selection.end - selection.start);
  return `Ln ${(line + 1).toLocaleString()}, Col ${selection.end - starts[line] + 1}${selected > 0 ? ` (${selected.toLocaleString()} selected)` : ''}`;
}

export const INDENTS: { value: Indent; label: string }[] = [
  { value: 2, label: 'Spaces: 2' },
  { value: 3, label: 'Spaces: 3' },
  { value: 4, label: 'Spaces: 4' },
  { value: 8, label: 'Spaces: 8' },
  { value: 'tab', label: 'Tabs' },
];

export interface Banner {
  text: string;
  tone: 'error' | 'warning';
  actions?: { label: string; does: FileManagerAction }[];
}

export function banners({ tab, listing, offline }: {
  // The file shown; null: the files, whose listing is
  tab: Tab | null;
  listing: FsListing | null;
  offline: boolean;
}): Banner[] {
  const text = tab?.kind === 'text' ? tab : null;
  const list: Banner[] = [];
  if (text?.external) {
    list.push({
      text:
        text.external.text === null
          ? 'Not saved: the file changed on the robot since it was read'
          : 'The file changed on the robot, and this one has changes',
      tone: 'warning',
      actions: [
        { label: 'Load it', does: { type: 'reload', id: text.id } },
        { label: 'Keep mine', does: { type: 'keep', id: text.id } },
      ],
    });
  }
  if (text?.missing) {
    list.push({ text: 'Deleted on the robot: saving makes it again', tone: 'warning' });
  }
  if (offline && (listing || text)) {
    list.push({ text: 'Cannot reach the robot: what is shown may be out of date', tone: 'error' });
  }
  if (!tab && listing && listing.truncated > 0) {
    list.push({ text: `${listing.truncated.toLocaleString()} more entries are not listed: the folder is too large`, tone: 'warning' });
  }
  return list;
}
