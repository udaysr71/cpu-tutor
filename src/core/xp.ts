/**
 * XP and ranks. XP counts every point earned by playing (not
 * the start cushion) and never goes down: spending points does not cost XP. A pure function of
 * the progress, so of the event log and the content.
 */
import type { Progress } from './progress.ts';

/**
 * Ranks are named after the hardware, from the bottom of the stack to the top. A rank comes when
 * the player passes the boss that builds that thing (game designer review #22), so the name is
 * always true. XP is shown beside it and still never goes down.
 */
export const RANKS: readonly { name: string; boss: string | null; level: string | null }[] = [
  { name: 'Switch', boss: null, level: null },
  { name: 'Gate', boss: 'L02-boss', level: 'L02' },
  { name: 'Adder', boss: 'L05-boss', level: 'L05' },
  { name: 'Register', boss: 'L08-boss', level: 'L08' },
  { name: 'Datapath', boss: 'L11-boss', level: 'L11' },
  { name: 'CPU', boss: 'L12-boss', level: 'L12' },
  { name: 'Architect', boss: 'L17-boss', level: 'L17' },
];

/** XP: the sum of the points that the rules gave, without the start points and the spends. */
export function xpOf(progress: Pick<Progress, 'expected'>): number {
  return progress.expected
    .filter((e) => e.amount > 0 && e.reason !== 'start')
    .reduce((n, e) => n + e.amount, 0);
}

export interface RankInfo {
  name: string;
  xp: number;
  /** The next rank and the level whose boss gives it, or null at the top. */
  next: { name: string; level: string } | null;
}

/** The highest rank whose boss is passed (ranks go in order: a later boss needs the earlier ones). */
export function rankOf(progress: Pick<Progress, 'expected' | 'puzzles'>): RankInfo {
  const passed = (id: string) => progress.puzzles[id]?.passed === true;
  let i = 0;
  while (i + 1 < RANKS.length && passed(RANKS[i + 1]!.boss!)) i++;
  const next = RANKS[i + 1];
  return {
    name: RANKS[i]!.name,
    xp: xpOf(progress),
    next: next ? { name: next.name, level: next.level! } : null,
  };
}
