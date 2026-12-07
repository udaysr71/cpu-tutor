/**
 * XP and ranks. XP counts every point earned by playing (not
 * the start cushion) and never goes down: spending points does not cost XP. A pure function of
 * the progress, so of the event log and the content.
 */
import type { Progress } from './progress.ts';

/** Ranks are named after the hardware, from the bottom of the stack to the top. */
export const RANKS: readonly { name: string; xp: number }[] = [
  { name: 'Switch', xp: 0 },
  { name: 'Gate', xp: 100 },
  { name: 'Adder', xp: 500 },
  { name: 'Register', xp: 1000 },
  { name: 'Datapath', xp: 1600 },
  { name: 'CPU', xp: 2200 },
  { name: 'Architect', xp: 3000 },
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
  /** The next rank and the XP it needs, or null at the top. */
  next: { name: string; xp: number } | null;
}

export function rankOf(xp: number): RankInfo {
  let i = 0;
  while (i + 1 < RANKS.length && xp >= RANKS[i + 1]!.xp) i++;
  const next = RANKS[i + 1] ?? null;
  return { name: RANKS[i]!.name, xp, next: next ? { ...next } : null };
}
