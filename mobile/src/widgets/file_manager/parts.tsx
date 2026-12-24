// The File Manager's icons and colours on phones

import { useColorScheme, type TextStyle } from 'react-native';

import { entryIcon } from '../../../../src/client/widgets/file_manager/entry_icon.ts';
import type { Token } from '../../../../src/client/widgets/file_manager/highlight.ts';
import type { FileType } from '../../../../src/client/widgets/file_manager/model.ts';
import type { FsEntry } from '../../../../src/shared/file_manager.ts';
import type { Tone } from '../../parts.tsx';
import { Icon } from '../../svg.tsx';
import { useTheme, type Theme } from '../../theme.ts';

function typeColor(theme: Theme, type: FileType): string {
  switch (type) {
    case 'folder':
      return theme.accent;
    case 'bag':
      return theme.warning;
    case 'image':
      return theme.success;
    case 'archive':
      return '#a78bfa';
    default:
      return theme.textMuted;
  }
}

export function EntryIcon({ entry, size = 22 }: { entry: Pick<FsEntry, 'name' | 'kind' | 'bag' | 'mode'>; size?: number }) {
  const theme = useTheme();
  const { icon, type } = entryIcon(entry);
  return <Icon of={icon} size={size} color={typeColor(theme, type)} />;
}

// Of a disk, as it fills
export const USAGE_TONES = { ok: 'accent', warn: 'warning', full: 'danger' } as const satisfies Record<string, Tone>;

// The page's (src/client/styles.css, --fm-…)
const COLORS = {
  dark: {
    comment: '#7f8a9c',
    string: '#98c379',
    number: '#d19a66',
    atom: '#d19a66',
    keyword: '#c678dd',
    type: '#e5c07b',
    function: '#61afef',
    heading: '#61afef',
    variable: '#e06c75',
    tag: '#e06c75',
    attribute: '#d19a66',
    key: '#61afef',
    meta: '#56b6c2',
    link: '#56b6c2',
    punctuation: '#8b95a7',
  },
  light: {
    comment: '#7a7f8a',
    string: '#3f8f3e',
    number: '#986801',
    atom: '#986801',
    keyword: '#a626a4',
    type: '#a86f00',
    function: '#3366d6',
    heading: '#3366d6',
    variable: '#d03f32',
    tag: '#d03f32',
    attribute: '#986801',
    key: '#3366d6',
    meta: '#0177a8',
    link: '#0177a8',
    punctuation: '#6b7280',
  },
} satisfies Record<string, Partial<Record<Token, string>>>;

const FORMS: Partial<Record<Token, TextStyle>> = {
  comment: { fontStyle: 'italic' },
  heading: { fontWeight: '700' },
  emphasis: { fontWeight: '700' },
  link: { textDecorationLine: 'underline' },
};

export type TokenStyles = Partial<Record<Token, TextStyle>>;

function styled(colors: Partial<Record<Token, string>>): TokenStyles {
  const styles: TokenStyles = { ...FORMS };
  for (const [token, color] of Object.entries(colors) as [Token, string][]) {
    styles[token] = { ...FORMS[token], color };
  }
  return styles;
}

const STYLES = { dark: styled(COLORS.dark), light: styled(COLORS.light) };

export function useTokenStyles(): TokenStyles {
  return STYLES[useColorScheme() === 'dark' ? 'dark' : 'light'];
}

// What was searched for, and the match gone to
export const MATCH: TextStyle = { backgroundColor: 'rgba(240, 160, 32, 0.3)' };
export const CURRENT_MATCH: TextStyle = { backgroundColor: 'rgba(240, 160, 32, 0.65)' };

// Of the lines a tool indents, one way and the other: arrows to a bar
export function IndentIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 12h12m-5-5 5 5-5 5M20 5v14" />
    </svg>
  );
}

export function OutdentIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 12H8m5-5-5 5 5 5M4 5v14" />
    </svg>
  );
}
