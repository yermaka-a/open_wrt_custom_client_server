import { Platform } from 'react-native';

export type ThemeName = 'dark' | 'light';

export interface ThemeColors {
  bg: string;
  surface: string;
  surface2: string;
  surface3: string;
  border: string;
  borderStrong: string;
  text: string;
  textSoft: string;
  muted: string;
  faint: string;
  accent: string;
  accentStrong: string;
  accentSoft: string;
  blue: string;
  blueSoft: string;
  amber: string;
  amberSoft: string;
  violet: string;
  violetSoft: string;
  red: string;
  redSoft: string;
  track: string;
  chartGrid: string;
  navBg: string;
  shadow: string;
  cardShadowOpacity: number;
  elevation: number;
  statusBar: 'light' | 'dark';
}

const dark: ThemeColors = {
  bg: '#0a1017',
  surface: '#111923',
  surface2: '#17212d',
  surface3: '#1b2835',
  border: 'rgba(255,255,255,0.075)',
  borderStrong: 'rgba(255,255,255,0.13)',
  text: '#e9f1f8',
  textSoft: '#c1cedc',
  muted: '#8697aa',
  faint: '#657486',
  accent: '#59e2bd',
  accentStrong: '#2bcaa0',
  accentSoft: 'rgba(89,226,189,0.12)',
  blue: '#79baff',
  blueSoft: 'rgba(121,186,255,0.13)',
  amber: '#ffcc66',
  amberSoft: 'rgba(255,204,102,0.12)',
  violet: '#bca6ff',
  violetSoft: 'rgba(188,166,255,0.13)',
  red: '#ff8585',
  redSoft: 'rgba(255,133,133,0.12)',
  track: 'rgba(255,255,255,0.08)',
  chartGrid: 'rgba(255,255,255,0.07)',
  navBg: '#0d141c',
  shadow: '#000000',
  cardShadowOpacity: 0.22,
  elevation: 7,
  statusBar: 'light',
};

const light: ThemeColors = {
  bg: '#f2f5f7',
  surface: '#ffffff',
  surface2: '#f5f8fa',
  surface3: '#eef3f6',
  border: 'rgba(15,27,42,0.075)',
  borderStrong: 'rgba(15,27,42,0.14)',
  text: '#0f1b2a',
  textSoft: '#33475c',
  muted: '#66778a',
  faint: '#96a3b2',
  accent: '#0d9b76',
  accentStrong: '#087a5e',
  accentSoft: 'rgba(13,155,118,0.10)',
  blue: '#3379d6',
  blueSoft: 'rgba(51,121,214,0.10)',
  amber: '#c7820d',
  amberSoft: 'rgba(199,130,13,0.11)',
  violet: '#7558c8',
  violetSoft: 'rgba(117,88,200,0.10)',
  red: '#d64d4d',
  redSoft: 'rgba(214,77,77,0.09)',
  track: 'rgba(15,27,42,0.075)',
  chartGrid: 'rgba(15,27,42,0.07)',
  navBg: '#ffffff',
  shadow: '#0f1b2a',
  cardShadowOpacity: 0.08,
  elevation: 3,
  statusBar: 'dark',
};

export const themes: Record<ThemeName, ThemeColors> = { dark, light };

export function getTheme(name: ThemeName): ThemeColors {
  return themes[name] ?? dark;
}

export const monoFont = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

export const radius = {
  card: 23,
  cardSmall: 19,
  button: 14,
  input: 11,
  pill: 999,
};
