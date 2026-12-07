/**
 * Adaptivity: after 3 first-try passes in a row, offer to optimize:
 * a passed puzzle that still has stars to win. A pure function of the log and the content.
 */
import type { PublicPuzzle } from '../engine/index.ts';
import type { GameEvent } from './events.ts';
import { unitKey, type Progress } from './progress.ts';

/** First passes in a row, newest last, that came with no failed run before them. */
export function firstTryStreak(events: readonly GameEvent[]): number {
  const failed = new Set<string>();
  const passed = new Set<string>();
  let streak = 0;
  for (const e of events) {
    if (e.type !== 'attempt') continue;
    const key = unitKey(e.puzzle, e.section);
    if (passed.has(key)) continue;
    if (e.status === 'fail') failed.add(key);
    if (e.status === 'pass') {
      passed.add(key);
      streak = failed.has(key) ? 0 : streak + 1;
    }
  }
  return streak;
}

/** The first passed puzzle with gate targets and fewer than 3 stars, in play order. */
export function optimizeOffer(
  puzzles: readonly PublicPuzzle[],
  progress: Progress,
): PublicPuzzle | null {
  return (
    puzzles.find((p) => {
      const pp = progress.puzzles[p.id];
      return p.stars?.gates && pp?.passed && !pp.assisted && pp.bestStars < 3;
    }) ?? null
  );
}
