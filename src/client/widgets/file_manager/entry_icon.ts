// The icons of the files, by what they are

import type { ComponentType, SVGProps } from 'react';

import type { FsEntry } from '../../../shared/file_manager.ts';
import { ArchiveIcon, CodeIcon, FileIcon, FileTextIcon, FilmIcon, FolderIcon, ImageIcon, TerminalIcon } from '../../icons.tsx';
import { fileType, type FileType } from './model.ts';

const ICONS: Record<FileType, ComponentType<SVGProps<SVGSVGElement>>> = {
  folder: FolderIcon,
  bag: FilmIcon,
  text: FileTextIcon,
  image: ImageIcon,
  archive: ArchiveIcon,
  media: FilmIcon,
  program: TerminalIcon,
  other: FileIcon,
};

export function entryIcon(entry: Pick<FsEntry, 'name' | 'kind' | 'bag' | 'mode'>) {
  const type = entry.kind === 'other' ? 'other' : fileType(entry);
  return { icon: type === 'text' && /\.(py|cpp|hpp|h|c|cc|js|ts|sh)$/i.test(entry.name) ? CodeIcon : ICONS[type], type };
}
