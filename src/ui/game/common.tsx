/** Pieces shared by the puzzle screen and the boss screen. */
import { useEffect } from 'react';
import type { PublicPuzzle, StarTargets } from '../../engine/index.ts';
import { useGame } from './store.ts';

/** Words for the points line after a pass. */
const EARN_TEXT: Record<string, string> = {
  pass: 'pass',
  stars: 'stars',
  no_fail: 'no failed run',
  no_paid_hint: 'no paid hint',
  side_quest: 'side quest',
  rebuild: 'rebuild',
  review: 'review',
};

/** "+N points: pass 10 · stars 5" for the points that one event earned, or null. */
export function EarnedLine({ cause }: { cause: number | undefined }) {
  const progress = useGame((s) => s.progress);
  if (cause === undefined) return null;
  const earned = progress.expected.filter((x) => x.cause === cause && x.amount > 0);
  const total = earned.reduce((n, x) => n + x.amount, 0);
  if (total === 0) return null;
  return (
    <p className="earned">
      +{total} points:{' '}
      {earned.map((x) => `${EARN_TEXT[x.reason] ?? x.reason} ${x.amount}`).join(' · ')}
    </p>
  );
}

/** Puzzles whose puzzle_opened event this page has already asked for (StrictMode runs effects twice). */
const openedAsked = new Set<string>();

/** Records puzzle_opened the first time a puzzle (or a boss) opens. Stats time a pass from it. */
export function useOpenedOnce(puzzle: PublicPuzzle | undefined) {
  useEffect(() => {
    if (!puzzle) return;
    const { events, record } = useGame.getState();
    const seen = events.some((e) => e.type === 'puzzle_opened' && e.puzzle === puzzle.id);
    if (!seen && !openedAsked.has(puzzle.id)) {
      openedAsked.add(puzzle.id);
      void record({ type: 'puzzle_opened', puzzle: puzzle.id });
    }
  }, [puzzle]);
}

const nonEmpty = (t: StarTargets | undefined) =>
  t && Object.values(t).some((v) => v !== undefined) ? t : undefined;

/**
 * The star targets of a puzzle or a boss section, or undefined. A unit without targets (most
 * worksheets, many build puzzles) has no stars: a pass is all it can earn, so the UI shows
 * "Passed" in place of stars.
 */
export function starTargets(p: PublicPuzzle, section?: string): StarTargets | undefined {
  if (section !== undefined) return nonEmpty(p.sections?.find((s) => s.id === section)?.stars);
  return nonEmpty(p.stars);
}

/** True if the unit can earn more than one star. A boss has stars only if every section has. */
export function hasStars(p: PublicPuzzle, section?: string): boolean {
  if (p.sections && section === undefined)
    return p.sections.every((s) => starTargets(p, s.id) !== undefined);
  return starTargets(p, section) !== undefined;
}

/** "★★☆" for 2 of 3 stars. */
export const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

const METRIC: Record<keyof StarTargets, string> = {
  gates: 'NAND gates',
  depth: 'depth',
  bytes: 'bytes',
  cycles: 'cycles',
};

/** What each star needs, for example "1 star for a pass, 2 for depth ≤ 14, 3 for depth ≤ 11." */
export function starRule(t: StarTargets): string {
  const keys = (Object.keys(METRIC) as (keyof StarTargets)[]).filter((k) => t[k]);
  const at = (i: number) => keys.map((k) => `${METRIC[k]} ≤ ${t[k]![i]}`).join(' and ');
  return `1 star for a pass, 2 for ${at(1)}, 3 for ${at(2)}. Stars count size, not time.`;
}
