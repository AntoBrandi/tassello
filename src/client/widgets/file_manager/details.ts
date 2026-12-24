// The details of an entry, of several, or of the folder shown: what there is
// to say of them, for the page and the phones to draw.

import type { FsDetails, FsEntry } from '../../../shared/file_manager.ts';
import {
  ago,
  displayPath,
  fileType,
  formatFullDate,
  formatMode,
  formatSize,
  items,
  octalMode,
  parentOf,
} from './model.ts';

export interface DetailFact {
  name: string;
  value: string;
  // After it, less seen
  note?: string;
  // In full
  title?: string;
  // Of one width
  mono?: boolean;
  // The folder it names: gone to
  folder?: string;
  // A folder's size: computed when asked for (readings.ts)
  measured?: boolean;
}

export function entryFacts(details: FsDetails, home: string, now: number): DetailFact[] {
  const { path, space } = details;
  const parent = parentOf(path);
  const facts: DetailFact[] = [
    parent ? { name: 'Where', value: displayPath(parent, home), folder: parent } : { name: 'Where', value: 'The root' },
  ];
  if (details.kind === 'dir') {
    facts.push(
      {
        name: 'Holds',
        value: details.items === null ? 'Cannot be read' : items(details.items),
        note: details.hidden ? ` (${details.hidden} hidden)` : undefined,
      },
      { name: 'Size', value: '', measured: true },
    );
  } else {
    facts.push({
      name: 'Size',
      value: formatSize(details.size),
      note: details.size >= 1000 ? ` (${details.size.toLocaleString()} bytes)` : undefined,
    });
  }
  facts.push({ name: 'Modified', value: ago(details.modified, now), title: formatFullDate(details.modified) });
  if (details.created !== null) {
    facts.push({ name: 'Created', value: ago(details.created, now), title: formatFullDate(details.created) });
  }
  facts.push(
    { name: 'Owner', value: details.owner, note: `, group ${details.group}` },
    {
      name: 'Mode',
      value: formatMode(details.mode, details.kind, details.link !== null),
      note: ` ${octalMode(details.mode)}`,
      mono: true,
    },
  );
  if (details.link !== null) {
    facts.push({ name: 'Links to', value: details.link || '?' });
  }
  if (details.realPath) {
    facts.push({ name: 'Is at', value: displayPath(details.realPath, home) });
  }
  if (space) {
    facts.push({ name: 'Disk', value: `${formatSize(space.free)} free of ${formatSize(space.total)}`, note: ` on ${space.mount}` });
  }
  if (!details.writable) {
    facts.push({
      name: 'Access',
      value: details.readable ? 'Read only, for the server’s user' : 'Not readable by the server’s user',
    });
  }
  return facts;
}

// Of one folder: downloaded together
export function areTogether(paths: readonly string[]): boolean {
  return paths.every((path) => parentOf(path) === parentOf(paths[0]));
}

export function severalFacts(
  paths: readonly string[],
  entries: ReadonlyMap<string, FsEntry>,
  home: string,
): { where: string; facts: DetailFact[] } {
  const known = paths.map((path) => entries.get(path)).filter((entry) => entry !== undefined);
  const files = known.filter((entry) => entry.kind === 'file');
  const folders = known.filter((entry) => entry.kind === 'dir').length;
  return {
    where: areTogether(paths) ? `In ${displayPath(parentOf(paths[0]) ?? '/', home)}` : 'In several folders',
    facts: [
      { name: 'Files', value: files.length.toLocaleString() },
      { name: 'Folders', value: folders.toLocaleString() },
      {
        name: 'Size',
        value: formatSize(files.reduce((sum, entry) => sum + entry.size, 0)),
        note: folders > 0 ? ' of the files' : undefined,
      },
    ],
  };
}

// What opening an entry does; other: of what is neither a text nor an image
export function openLabel(entry: Pick<FsEntry, 'name' | 'kind' | 'bag' | 'mode'>, other: string): string {
  const type = fileType(entry);
  return entry.kind === 'dir' ? 'Open' : type === 'text' ? 'Edit' : type === 'image' ? 'View' : other;
}

export const PERMISSIONS: { who: string; shift: number }[] = [
  { who: 'Owner', shift: 6 },
  { who: 'Group', shift: 3 },
  { who: 'Others', shift: 0 },
];

export function permissionBits(folder: boolean): { label: string; bit: number }[] {
  return [
    { label: 'Read', bit: 4 },
    { label: 'Write', bit: 2 },
    { label: folder ? 'Enter' : 'Run', bit: 1 },
  ];
}
