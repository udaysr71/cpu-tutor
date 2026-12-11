/**
 * "Before you start": the lesson sections that a puzzle uses first (learning review #1). The level
 * lesson keeps an overview; each idea is read right before the puzzle that needs it. The page shows
 * when the puzzle opens and is not passed yet, once per visit; a button brings it back later.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PublicPuzzle } from '../../engine/index.ts';
import { puzzleProgress } from '../../core/progress.ts';
import { LessonArticle } from './LessonText.tsx';
import { ScreenHeader } from './ScreenHeader.tsx';
import { useGame } from './store.ts';

/** Puzzles started in this visit: coming back to one (a boss after a section) skips the page. */
const started = new Set<string>();

export function BeforeYouStart({
  puzzle,
  children,
}: {
  puzzle: PublicPuzzle;
  children: ReactNode;
}) {
  const passed = useGame((s) => puzzleProgress(s.progress, puzzle.id).passed);
  const [reading, setReading] = useState(
    () => puzzle.before !== undefined && !passed && !started.has(puzzle.id),
  );
  const moved = useRef(false);
  // After "Start", focus goes to the puzzle's heading, as on a screen change.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    const h1 = document.querySelector<HTMLElement>('main h1');
    if (h1) {
      h1.tabIndex = -1;
      h1.focus();
    }
  }, [reading]);
  if (!puzzle.before) return <>{children}</>;
  const toggle = (r: boolean) => {
    moved.current = true;
    if (!r) started.add(puzzle.id);
    setReading(r);
  };
  if (reading)
    return (
      <main className="map before-page">
        <ScreenHeader title={`Before you start: ${puzzle.title}`} />
        <p className="note">
          This puzzle is the first to use the ideas below. Read them, then start. You can open this
          page again from the puzzle.
        </p>
        <LessonArticle title={`Before you start: ${puzzle.title}`} lesson={puzzle.before} />
        <button className="primary" onClick={() => toggle(false)}>
          Start the puzzle
        </button>
      </main>
    );
  return (
    <>
      {children}
      <button className="before-again" onClick={() => toggle(true)}>
        Read again: {puzzle.before.titles.join(', ')}
      </button>
    </>
  );
}
