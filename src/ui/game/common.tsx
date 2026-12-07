/** Pieces shared by the puzzle screen and the boss screen. */
import { useEffect } from 'react';
import type { PublicPuzzle } from '../../engine/index.ts';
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
