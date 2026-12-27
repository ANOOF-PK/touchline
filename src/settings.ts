import type { Side } from './rules';

export const COLOURS = {
  blue: { name: 'Blue', hex: '#1673f0', light: '#3fb0ff', dark: '#0a3a9c' },
  red: { name: 'Red', hex: '#e2242f', light: '#ff6a55', dark: '#96101f' },
  purple: { name: 'Purple', hex: '#7b3ff2', light: '#a678ff', dark: '#3f1a96' },
  orange: { name: 'Orange', hex: '#f0740a', light: '#ffa03d', dark: '#9c4300' },
  pink: { name: 'Pink', hex: '#e0338a', light: '#ff6fb5', dark: '#8c1255' },
  black: { name: 'Black', hex: '#3a4050', light: '#596074', dark: '#14171f' }
};
export type Colour = keyof typeof COLOURS;
export type Settings = { mode: 'cpu' | 'pvp'; colours: Record<Side, Colour>; goals: number };

export function loadSettings(): Settings {
  const fallback: Settings = { mode: 'cpu', colours: { blue: 'blue', red: 'red' }, goals: 3 };
  try {
    const s = JSON.parse(localStorage.getItem('touchline-settings') ?? 'null');
    if (s && s.colours && COLOURS[s.colours.blue as Colour] && COLOURS[s.colours.red as Colour]) return { ...fallback, ...s };
  } catch { /* storage blocked */ }
  return fallback;
}
export function saveSettings(s: Settings) {
  try { localStorage.setItem('touchline-settings', JSON.stringify(s)); } catch { /* storage blocked */ }
}
