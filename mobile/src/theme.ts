// The page's colours (src/client/styles.css), light or dark as the phone is

import { useColorScheme } from 'react-native';

const dark = {
  bg: '#0d1016',
  surface: '#151a22',
  surface2: '#1b212b',
  surface3: '#242b37',
  border: '#29313e',
  borderStrong: '#3a4352',
  text: '#e6e9ef',
  textMuted: '#8b95a7',
  accent: '#4f8cff',
  accentStrong: '#3a77ef',
  accentSoft: 'rgba(79, 140, 255, 0.16)',
  success: '#2fbf71',
  danger: '#f05252',
  // Behind white text
  dangerStrong: '#c93434',
  dangerSoft: 'rgba(240, 82, 82, 0.14)',
  warning: '#f0a020',
  mapUnknown: '#586172',
  // Of charts, in order
  series: ['#4f8cff', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'],
  // Of logs and diagnostics
  levels: {
    ok: '#2fbf71',
    debug: '#5fb3a1',
    info: '#4f8cff',
    warn: '#f0a020',
    error: '#f05252',
    fatal: '#d56cff',
    stale: '#a395f0',
  },
  // Behind their rows
  levelsSoft: {
    warn: 'rgba(240, 160, 32, 0.09)',
    error: 'rgba(240, 82, 82, 0.11)',
    fatal: 'rgba(213, 108, 255, 0.16)',
  },
};

export type Theme = typeof dark;

const light: Theme = {
  ...dark,
  bg: '#eef1f5',
  surface: '#ffffff',
  surface2: '#f4f6f9',
  surface3: '#e7ebf0',
  border: '#dce1e8',
  borderStrong: '#c3cad5',
  text: '#172030',
  textMuted: '#5d6879',
  accent: '#2f6fed',
  accentStrong: '#1f5ad6',
  accentSoft: 'rgba(47, 111, 237, 0.12)',
  mapUnknown: '#a7afbb',
  series: ['#2f6fed', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'],
  levels: {
    ok: '#1f9a5a',
    debug: '#2c8270',
    info: '#2f6fed',
    warn: '#a86400',
    error: '#cf2f2f',
    fatal: '#9327c4',
    stale: '#6a58c9',
  },
};

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

export const RADIUS = 10;
export const MONO = 'monospace';

// One of its colours, #rrggbb, seen through. In few steps: canvases keep the
// colours made.
export function faded(color: string, opacity: number): string {
  if (opacity >= 1) {
    return color;
  }
  const alpha = Math.min(255, Math.round(Math.max(0, opacity) * 16) * 16);
  return `${color}${alpha.toString(16).padStart(2, '0')}`;
}
