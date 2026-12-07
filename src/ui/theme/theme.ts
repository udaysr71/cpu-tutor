/**
 * The two themes: dark = Darcula-style grey, light = the maker's bench.
 * The CSS tokens live in theme.css; the canvas renderer gets the same colours from CANVAS here.
 * The choice is a display setting only. It is not in the event log and changes no result.
 */
import { create } from 'zustand';

export type ThemeName = 'dark' | 'light';

const KEY = 'cpu-tutor.theme';

/** Canvas colours for draw.ts. Keep them in step with theme.css. */
export const CANVAS: Record<ThemeName, CanvasColors> = {
  dark: {
    bg: '#2b2b2b',
    grid: '#3a3c3f',
    gridStyle: 'dots',
    part: '#3c3f41',
    border: '#5e6366',
    head: '#313335',
    shadow: '#1a1b1d',
    ink: '#dfe1e5',
    onInk: '#1e1f22',
    muted: '#a1a8b0',
    on: '#ffc66d',
    onGlow: 'rgba(255, 198, 109, 0.35)',
    off: '#6b7075',
    unknown: '#4e5254',
    accent: '#6897bb',
    bad: '#ff6b68',
    critical: '#9876aa',
    label: '#dfe1e5',
  },
  light: {
    bg: '#e3f1e2',
    grid: '#b7d6bd',
    gridStyle: 'lines',
    part: '#ffffff',
    border: '#073642',
    head: '#fdf6e3',
    shadow: '#073642',
    ink: '#073642',
    onInk: '#073642',
    muted: '#52676e',
    on: '#e8590c',
    onGlow: 'rgba(232, 89, 12, 0.3)',
    off: '#93a1a1',
    unknown: '#b7c4c4',
    accent: '#c42a74',
    bad: '#c42a74',
    critical: '#268bd2',
    label: '#073642',
  },
};

export interface CanvasColors {
  bg: string;
  grid: string;
  gridStyle: 'dots' | 'lines';
  part: string;
  border: string;
  head: string;
  shadow: string;
  ink: string;
  /** Text on a lit (value 1) fill. */
  onInk: string;
  muted: string;
  on: string;
  onGlow: string;
  off: string;
  unknown: string;
  accent: string;
  bad: string;
  /** The slowest path (critical path) after a pass. */
  critical: string;
  /** Text drawn on the ground, not on a part. */
  label: string;
}

function initialTheme(): ThemeName {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Storage can be off; use the system setting.
  }
  if (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches)
    return 'light';
  return 'dark';
}

function applyTheme(t: ThemeName) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.add('theme');
  root.classList.toggle('dark', t === 'dark');
  root.classList.toggle('light', t === 'light');
}

interface ThemeState {
  theme: ThemeName;
  setTheme: (t: ThemeName) => void;
}

export const useTheme = create<ThemeState>((set) => ({
  theme: initialTheme(),
  setTheme: (theme) => {
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // Not saved; the theme still changes for this visit.
    }
    applyTheme(theme);
    set({ theme });
  },
}));

applyTheme(useTheme.getState().theme);

export const reducedMotion = () =>
  (typeof document !== 'undefined' &&
    document.documentElement.classList.contains('reduce-motion')) ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/**
 * Change the theme. The new theme grows as a circle from the point (x, y) over the screen
 * (View Transitions API, 0.7 s out-expo). Without the API or with reduced motion, it changes at once.
 */
export function switchTheme(x: number, y: number) {
  const { theme, setTheme } = useTheme.getState();
  const next: ThemeName = theme === 'dark' ? 'light' : 'dark';
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { ready: Promise<void> };
  };
  if (!doc.startViewTransition || reducedMotion()) {
    setTheme(next);
    return;
  }
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const vt = doc.startViewTransition(() => setTheme(next));
  void vt.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      {
        duration: 700,
        easing: 'cubic-bezier(.16,1,.3,1)',
        pseudoElement: '::view-transition-new(root)',
      },
    );
  });
}
