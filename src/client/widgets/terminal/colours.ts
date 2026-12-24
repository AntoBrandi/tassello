// The terminal's colours, dark and light: the 16 a program names, and its own

const NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const;

type Name = (typeof NAMES)[number];

export type TerminalColors = Record<
  'background' | 'foreground' | 'cursor' | 'cursorAccent' | 'selectionBackground' | Name | `bright${Capitalize<Name>}`,
  string
>;

export const DARK: TerminalColors = {
  background: '#0b0e14',
  foreground: '#d5dae3',
  cursor: '#4f8cff',
  cursorAccent: '#0b0e14',
  selectionBackground: 'rgba(79, 140, 255, 0.35)',
  black: '#1c212b',
  red: '#f0676b',
  green: '#4fc98a',
  yellow: '#e8b94f',
  blue: '#5b9bff',
  magenta: '#c57ff0',
  cyan: '#4cc3d6',
  white: '#c9d0db',
  brightBlack: '#5d6879',
  brightRed: '#ff8a8d',
  brightGreen: '#79e0a8',
  brightYellow: '#f5d27a',
  brightBlue: '#8bb8ff',
  brightMagenta: '#dba6f7',
  brightCyan: '#7fdced',
  brightWhite: '#f2f4f8',
};

export const LIGHT: TerminalColors = {
  background: '#ffffff',
  foreground: '#1f2733',
  cursor: '#2f6fed',
  cursorAccent: '#ffffff',
  selectionBackground: 'rgba(47, 111, 237, 0.25)',
  black: '#1f2733',
  red: '#c92a2a',
  green: '#2b8a3e',
  yellow: '#9c6500',
  blue: '#1f5ad6',
  magenta: '#9327c4',
  cyan: '#0c7c8c',
  white: '#8b95a7',
  brightBlack: '#5d6879',
  brightRed: '#e03131',
  brightGreen: '#37b24d',
  brightYellow: '#b57900',
  brightBlue: '#2f6fed',
  brightMagenta: '#ae3ec9',
  brightCyan: '#1098ad',
  brightWhite: '#c3cad5',
};

const hex = (value: number) => value.toString(16).padStart(2, '0');

// xterm's 256: the 16, a cube of 6 levels of each primary, and 24 greys
export function paletteOf(colors: TerminalColors): string[] {
  const named = NAMES.map((name) => colors[name]);
  const bright = NAMES.map((name) => colors[`bright${name[0].toUpperCase()}${name.slice(1)}` as `bright${Capitalize<Name>}`]);
  const level = (step: number) => hex(step === 0 ? 0 : 55 + 40 * step);
  const cube = Array.from({ length: 216 }, (_, i) => `#${level(Math.floor(i / 36))}${level(Math.floor(i / 6) % 6)}${level(i % 6)}`);
  const greys = Array.from({ length: 24 }, (_, i) => `#${hex(8 + 10 * i).repeat(3)}`);
  return [...named, ...bright, ...cube, ...greys];
}
