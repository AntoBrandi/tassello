// What takes the space: the disks in words, and the analysis of a folder, as
// bars and lists for the page and the phones to draw.

import type { FsAnalysis, FsDisk } from '../../../shared/file_manager.ts';
import { ago, baseName, counted, formatSize, joinPath, parentOf, usageTone } from './model.ts';

// Of the folder's entries, at most
const MAX_LARGEST = 12;

function share(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : '';
}

export function diskTexts(disk: FsDisk) {
  const size = disk.used + disk.free;
  const inodes = disk.inodes && disk.inodes.total > 0 ? disk.inodes : null;
  const inodesUsed = inodes ? inodes.total - inodes.free : 0;
  return {
    tone: usageTone(disk.used, size),
    about: `${disk.device} · ${disk.type}${disk.readOnly ? ' · read-only' : ''}`,
    free: formatSize(disk.free),
    of: ` free of ${formatSize(disk.total)}`,
    used: `${formatSize(disk.used)} used, ${share(disk.used, size)}`,
    // Nearly as many files as it can have
    inodes:
      inodes && usageTone(inodesUsed, inodes.total) !== 'ok'
        ? `${share(inodesUsed, inodes.total)} of its inodes used: ${counted(inodes.free, 'file')} more at most`
        : null,
  };
}

export interface Bar {
  key: string;
  label: string;
  size: string;
  // Of the longest, 0–1
  share: number;
  note: string;
  // Where it is; a file, shown in its folder. Without: of no one entry
  path?: string;
  folder?: boolean;
}

export interface FoundFile {
  path: string;
  name: string;
  // Its folder, within the one analyzed; '' that one
  where: string;
  value: string;
}

export function largestInside({ path, size, children }: FsAnalysis): Bar[] {
  const shown = children.filter((child) => child.size > 0).slice(0, MAX_LARGEST);
  const largest = Math.max(1, ...shown.map((child) => child.size));
  return shown.map((child) => {
    const folder = child.kind === 'dir';
    return {
      key: child.name,
      label: `${child.name}${folder ? '/' : ''}`,
      size: formatSize(child.size),
      share: child.size / largest,
      note: `${share(child.size, size)}${folder ? ` · ${counted(child.files, 'file')}` : ''}`,
      path: joinPath(path, child.name),
      folder,
    };
  });
}

export function sizeByType({ size, types }: FsAnalysis): Bar[] {
  const largest = Math.max(1, ...types.map((type) => type.size));
  return types.map((type) => ({
    key: type.type,
    label: type.type ? type.type.slice(1) : 'No extension',
    size: formatSize(type.size),
    share: type.size / largest,
    note: `${share(type.size, size)} · ${counted(type.files, 'file')}`,
  }));
}

function found(folder: string, path: string, value: string): FoundFile {
  return { path: joinPath(folder, path), name: baseName(path), where: path.includes('/') ? (parentOf(path) ?? '') : '', value };
}

export function largestFiles({ path, largest }: FsAnalysis): FoundFile[] {
  return largest.map((file) => found(path, file.path, formatSize(file.size)));
}

export function latestFiles({ path, recent }: FsAnalysis, now: number): FoundFile[] {
  return recent.map((file) => found(path, file.path, ago(file.modified, now)));
}

// size: said first. partial: what was left out, null if nothing
export function analysisSummary(result: FsAnalysis): { size: string; what: string; note: string; partial: string | null } {
  const left = [
    result.partial && `${result.partial}: at least as much`,
    result.unreadable > 0 && `${counted(result.unreadable, 'folder')} not readable`,
    result.mounts > 0 && `${counted(result.mounts, 'other disk')} left out`,
  ].filter(Boolean);
  return {
    size: formatSize(result.size),
    what: ` in ${counted(result.files, 'file')} and ${counted(result.folders, 'folder')}`,
    note: ` (${formatSize(result.disk)} on the disk${result.links > 0 ? `, ${counted(result.links, 'link')} not followed` : ''})`,
    partial: left.length > 0 ? left.join('; ') : null,
  };
}
