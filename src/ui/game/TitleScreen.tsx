/**
 * The title screen: the wordmark with a NAND chip for the O,
 * the line "Build a computer from one gate.", one button, Bit, and the facts from the save that
 * matter now. Enter or the button opens the map.
 */
import { useEffect } from 'react';
import { puzzleProgress } from '../../core/progress.ts';
import { dueCards } from '../../core/review.ts';
import { Bit } from '../theme/Bit.tsx';
import { ThemeSwitch } from '../theme/ThemeSwitch.tsx';
import { useGame } from './store.ts';

export function TitleScreen({ onStart }: { onStart: () => void }) {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const persistent = useGame((s) => s.persistent);
  const parts = bundle.puzzles.filter((p) => p.type !== 'lesson');
  const built = parts.filter((p) => puzzleProgress(progress, p.id).passed).length;
  const due = dueCards(progress.cards, new Date().toISOString()).length;
  const fresh = built === 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onStart();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStart]);

  const facts = fresh
    ? []
    : [
        `${built} of ${parts.length} puzzles solved`,
        ...(due > 0 ? [`${due} card${due === 1 ? '' : 's'} due`] : []),
      ];

  return (
    <main className="title-screen">
      <div className="title-top">
        <ThemeSwitch />
      </div>
      <div className="title-center">
        <h1 className="wordmark-big" aria-label="CPU Tutor">
          <span aria-hidden="true">CPU&nbsp;TUT</span>
          <span className="o-chip" aria-hidden="true">
            <span className="o-pins" />
            <span className="o-body">NAND</span>
            <span className="o-pins" />
          </span>
          <span aria-hidden="true">R</span>
        </h1>
        <p className="title-tag">Build a computer from one gate.</p>
        <button className="primary go title-go" onClick={onStart} autoFocus>
          <span>{fresh ? 'Start' : 'Continue'}</span>
          <kbd aria-hidden="true">Enter</kbd>
          <span className="go-arrow" aria-hidden="true">
            →
          </span>
        </button>
        {facts.length > 0 && <p className="title-facts">{facts.join(' · ')}</p>}
        {!persistent && (
          <p className="warn-box title-warn">
            This browser cannot store progress. Export a save file from the map before you close the
            page.
          </p>
        )}
      </div>
      <div className="title-bit">
        <Bit size={120} />
      </div>
    </main>
  );
}
