/**
 * Game state: the content bundle, the event log and the progress derived from it.
 * Every change goes through record(), which appends one event to storage.
 */
import { create } from 'zustand';
import type { EventPayload, GameEvent } from '../../core/events.ts';
import { earnedAchievements, type EarnedAchievement } from '../../core/achievements.ts';
import { migrateLog } from '../../core/migrate.ts';
import {
  deriveProgress,
  pendingPoints,
  pendingSkipLoans,
  type Progress,
} from '../../core/progress.ts';
import type { Bundle } from '../../engine/index.ts';
import type { Netlist } from '../../engine/index.ts';
import {
  deleteProfile,
  exportSave,
  openStorage,
  parseSave,
  type GameStorage,
} from '../../storage/index.ts';
import { currentProfile, markCopied, removeProfile, setCurrentProfile } from './profiles.ts';
import { loadBundle, loadSolution } from './contentSource.ts';

export type Screen =
  | { kind: 'map' }
  /** A puzzle; for a boss, `section` opens one section, and no section opens the boss screen. */
  | { kind: 'puzzle'; id: string; section?: string }
  | { kind: 'sandbox'; netlist?: Netlist }
  | { kind: 'stats' }
  | { kind: 'review' }
  | { kind: 'codex' }
  | { kind: 'achievements' }
  | { kind: 'daily' }
  | { kind: 'level'; level: string }
  | { kind: 'settings' }
  | { kind: 'parts' }
  | { kind: 'help' }
  | { kind: 'guide'; chapter?: string; from?: Screen }
  | { kind: 'poster' };

export interface GameState {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  bundle: Bundle | null;
  events: GameEvent[];
  progress: Progress;
  /** False when progress is only in memory (no IndexedDB): it is lost on reload. */
  persistent: boolean;
  screen: Screen;
  init: () => Promise<void>;
  open: (screen: Screen) => void;
  /**
   * Appends one event, then the points it earns or spends (with their hash chain).
   * Returns the event and whether the rules accepted it (a purchase can be refused).
   */
  record: (payload: EventPayload) => Promise<{ event: GameEvent; accepted: boolean }>;
  exportSave: () => string;
  /** Replaces all progress with a save file. Throws SaveFileError on a bad file. */
  importSave: (text: string) => Promise<void>;
  /** Deletes all progress on this device and starts a new game. */
  resetAll: () => Promise<void>;
  /** The local profile in use (src/ui/game/profiles.ts). */
  profile: string;
  /** Opens another profile (a new name starts a new game). */
  switchProfile: (name: string) => Promise<void>;
  /** Deletes another profile and all its progress. */
  deleteProfile: (name: string) => Promise<void>;
  /** Device settings of this profile that are not progress (the backup folder). */
  getMeta: (key: string) => Promise<unknown>;
  setMeta: (key: string, value: unknown) => Promise<void>;
  /** Achievements earned, derived from the log (src/core/achievements.ts). */
  achievements: EarnedAchievement[];
  /** Achievements earned since the screen last showed them, for the toast. */
  toasts: string[];
  dismissToast: () => void;
  /** Canvas drafts by unit key. Not progress: no result depends on them. */
  drafts: Record<string, string>;
  /** Stores the canvas draft of a unit (null deletes it). */
  saveDraft: (key: string, text: string | null) => void;
}

let storage: GameStorage | null = null;
/** The running init, so a second call (React StrictMode runs effects twice) waits for the first. */
let initRun: Promise<void> | null = null;
/** Writes run one at a time: each record() sees the events of the one before. */
let writes: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const run = writes.then(job, job);
  writes = run.catch(() => undefined);
  return run;
}

export const useGame = create<GameState>()((set, get) => ({
  status: 'loading',
  error: null,
  bundle: null,
  events: [],
  progress: deriveProgress([]),
  persistent: false,
  screen: { kind: 'map' },
  profile: currentProfile(),
  switchProfile: async (name) => {
    await writes;
    setCurrentProfile(name);
    initRun = null;
    set({ status: 'loading', screen: { kind: 'map' }, profile: name, drafts: {}, toasts: [] });
    await get().init();
  },
  deleteProfile: async (name) => {
    if (name === get().profile) throw new Error('Open another profile first.');
    removeProfile(name);
    await deleteProfile(name);
  },
  getMeta: (key) => (storage ? storage.getMeta(key) : Promise.resolve(undefined)),
  setMeta: (key, value) => (storage ? storage.setMeta(key, value) : Promise.resolve()),

  resetAll: async () => {
    if (!storage) throw new Error('Storage is not open.');
    await serial(async () => {
      await storage!.replaceAll([]);
      await storage!.clearDrafts();
    });
    initRun = null;
    set({ status: 'loading', screen: { kind: 'map' } });
    await get().init();
  },
  init: () =>
    (initRun ??= serial(async () => {
      try {
        const opened = openStorage(currentProfile());
        storage = opened.storage;
        const [bundle, loaded, drafts] = await Promise.all([
          loadBundle(),
          storage.load(),
          storage.loadDrafts().catch(() => ({})),
        ]);
        // Old ids in the stored log read as their current names (content/migrations.yaml).
        let events = migrateLog(loaded, bundle.renames);
        if (events.length === 0) {
          // A new profile: the first event earns the start points.
          const at = new Date().toISOString();
          await storage.append({ type: 'game_started' }, at);
          for (const pts of pendingPoints(await storage.load(), bundle))
            await storage.append(pts, at);
          events = migrateLog(await storage.load(), bundle.renames);
        }
        // Ask the browser not to clear app data. The answer does not matter here.
        void navigator.storage?.persist?.().catch(() => false);
        set({
          status: 'ready',
          bundle,
          events,
          progress: deriveProgress(events, bundle),
          achievements: earnedAchievements(events, bundle),
          persistent: opened.persistent,
          drafts,
        });
      } catch (e) {
        set({ status: 'error', error: (e as Error).message });
      }
    })),
  open: (screen) => set({ screen }),
  record: (payload) =>
    serial(async () => {
      if (!storage) throw new Error('Storage is not open.');
      const bundle = get().bundle;
      if (!bundle) throw new Error('Content is not loaded.');
      // The time is stored only; no result depends on it (CLAUDE.md rule 3).
      const at = new Date().toISOString();
      const event = await storage.append(payload, at);
      const events = [...get().events, event];
      for (const pts of pendingPoints(events, bundle)) events.push(await storage.append(pts, at));
      let progress = deriveProgress(events, bundle);
      // A passed skip test lends the chips of the puzzles it passed over.
      const loans = pendingSkipLoans(bundle, progress);
      for (const p of loans) {
        const sol = await loadSolution(bundle, p.id);
        const loan: EventPayload = {
          type: 'chip_loaned',
          puzzle: p.id,
          name: p.unlocks_part!,
          netlist: sol.circuit!,
        };
        events.push(await storage.append(loan, at));
      }
      if (loans.length > 0) progress = deriveProgress(events, bundle);
      const achievements = earnedAchievements(events, bundle);
      const had = new Set(get().achievements.map((a) => a.id));
      const fresh = achievements.filter((a) => !had.has(a.id)).map((a) => a.id);
      set({ events, progress, achievements, toasts: [...get().toasts, ...fresh] });
      return { event, accepted: !progress.rejected.includes(event.seq) };
    }),
  achievements: [],
  toasts: [],
  dismissToast: () => set({ toasts: get().toasts.slice(1) }),
  drafts: {},
  saveDraft: (key, text) => {
    if ((get().drafts[key] ?? null) === text) return;
    const rest = Object.entries(get().drafts).filter(([k]) => k !== key);
    set({ drafts: Object.fromEntries(text === null ? rest : [...rest, [key, text]]) });
    // A lost draft costs only scratch work, so a failed write is ignored.
    if (storage) void storage.saveDraft(key, text).catch(() => undefined);
  },
  exportSave: () => {
    markCopied(get().profile);
    return exportSave(get().events, get().bundle?.content_version ?? 0);
  },
  importSave: (text) =>
    serial(async () => {
      if (!storage) throw new Error('Storage is not open.');
      const save = parseSave(text, get().bundle?.content_version ?? 0);
      await storage.replaceAll(save.events);
      // Drafts belong to the old progress; the imported game starts from its tested layouts.
      await storage.clearDrafts();
      const events = migrateLog(await storage.load(), get().bundle?.renames);
      set({
        events,
        progress: deriveProgress(events, get().bundle),
        achievements: get().bundle ? earnedAchievements(events, get().bundle!) : [],
        toasts: [],
        drafts: {},
        screen: { kind: 'map' },
      });
    }),
}));
