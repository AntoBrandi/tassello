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
};

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

export const RADIUS = 10;
export const MONO = 'monospace';
