/**
 * Display settings: wire palette, text size, motion,
 * default run speed, and the answers of the welcome questions. They live in localStorage, are
 * not in the event log, and change no result (CLAUDE.md rule 3).
 */
import { create } from 'zustand';
import { CANVAS, type CanvasColors, type ThemeName } from './theme.ts';

export type Palette = 'standard' | 'colorblind';
export type Motion = 'system' | 'reduce';

export interface Settings {
  palette: Palette;
  /** Text size in percent of the normal size. */
  textSize: 100 | 115 | 130;
  motion: Motion;
  /** Instructions per second for Run in the program bench; 0 = full speed. */
  runSpeed: number;
  /** Minutes the player wants per review session (welcome question). */
  session: 5 | 10 | 20;
  /** Welcome questions answered (or skipped). */
  onboarded: boolean;
  background: string;
  goal: string;
  /** Single-letter shortcuts in the circuit editor work outside the canvas too (WCAG 2.1.4). */
  singleKeys: boolean;
}

const KEY = 'cpu-tutor.settings';

export const DEFAULT_SETTINGS: Settings = {
  palette: 'standard',
  textSize: 100,
  motion: 'system',
  runSpeed: 10,
  session: 10,
  onboarded: false,
  background: '',
  goal: '',
  singleKeys: true,
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    // Storage can be off: use the defaults.
  }
  return { ...DEFAULT_SETTINGS };
}

function apply(s: Settings) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('palette-cb', s.palette === 'colorblind');
  root.classList.toggle('reduce-motion', s.motion === 'reduce');
  root.style.fontSize = s.textSize === 100 ? '' : `${s.textSize}%`;
}

interface SettingsState {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
}

export const useSettings = create<SettingsState>((set, get) => ({
  settings: load(),
  update: (patch) => {
    const settings = { ...get().settings, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      // Not saved; the setting still holds for this visit.
    }
    apply(settings);
    set({ settings });
  },
}));

apply(useSettings.getState().settings);

/**
 * Colour-blind-safe wire colours (Okabe–Ito blue for 1, a dark grey for 0, vermillion for
 * errors). Colour is never the only cue: buses show their value as text, a 1-bit wire at 0
 * is dashed and a wire with no value is dotted (draw.ts).
 */
const CB: Record<ThemeName, Partial<CanvasColors>> = {
  dark: { on: '#56b4e9', onGlow: 'rgba(86, 180, 233, 0.35)', bad: '#e69f00', accent: '#e69f00' },
  light: { on: '#0072b2', onGlow: 'rgba(0, 114, 178, 0.3)', bad: '#d55e00', accent: '#d55e00' },
};

export function canvasColors(theme: ThemeName): CanvasColors {
  const base = CANVAS[theme];
  return useSettings.getState().settings.palette === 'colorblind'
    ? { ...base, ...CB[theme] }
    : base;
}

/** True when the player or the system asks for less motion. */
export const motionReduced = () =>
  useSettings.getState().settings.motion === 'reduce' ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
