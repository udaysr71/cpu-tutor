/**
 * The help panel: the hint ladder with prices, the solution with its
 * unlock rule, and the assisted mark. Misconception hints and the first failing row are free and
 * show in the test report. Every purchase shows its price and asks once.
 */
import { useState } from 'react';
import {
  hintNeedsRun,
  isOpen,
  loanLock,
  puzzleProgress,
  solutionLock,
} from '../../core/progress.ts';
import { loadSolution } from './contentSource.ts';
import { dueCards, REVIEW_POINTS } from '../../core/review.ts';
import { RichText } from './RichText.tsx';
import { SolutionView } from './SolutionView.tsx';
import { Notebook } from './Notebook.tsx';
import { errorReport } from '../errorLog.ts';
import { LessonLink } from './LessonText.tsx';
import { hasStars } from './common.tsx';
import { useGame } from './store.ts';
import type { Unit } from './unit.ts';

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

/** Ways to earn points when the next purchase is too expensive (nobody is blocked for good). */
function EarnTips({ current }: { current: string }) {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const open = useGame((s) => s.open);
  const improvable = bundle.puzzles.filter((p) => {
    const pp = puzzleProgress(progress, p.id);
    return (
      p.id !== current &&
      hasStars(p) &&
      pp.passed &&
      !pp.assisted &&
      pp.bestStars < 3 &&
      isOpen(p, progress)
    );
  });
  const due = dueCards(progress.cards, new Date().toISOString()).length;
  return (
    <div className="earn">
      <p>You need more points. Earn them here:</p>
      {due > 0 && (
        <p>
          <button className="link" onClick={() => open({ kind: 'review' })}>
            Review {due} due card{due === 1 ? '' : 's'}
          </button>{' '}
          (+{REVIEW_POINTS} point each, up to 20 a day: a drill card pays when you pick right)
        </p>
      )}
      {improvable.length === 0 && due === 0 ? (
        <p className="note">Pass this puzzle, or get more stars in it.</p>
      ) : (
        <ul>
          {improvable.map((p) => (
            <li key={p.id}>
              <button className="link" onClick={() => open({ kind: 'puzzle', id: p.id })}>
                {p.title}
              </button>{' '}
              {stars(puzzleProgress(progress, p.id).bestStars)}: each new star gives{' '}
              {p.points.star ?? 0} points
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function HelpPanel({ unit, onRebuild }: { unit: Unit; onRebuild: () => void }) {
  const { puzzle, section } = unit;
  const where = { puzzle: puzzle.id, ...(section !== undefined ? { section } : {}) };
  const progress = useGame((s) => s.progress);
  const record = useGame((s) => s.record);
  const [showSolution, setShowSolution] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const pp = puzzleProgress(progress, puzzle.id, section);
  const balance = progress.balance;
  const next = unit.hints[pp.hintsOpened];
  const lock = solutionLock(puzzle, progress, section);
  const bundle = useGame((s) => s.bundle)!;
  // A loaner chip: only for a whole puzzle that unlocks a part.
  const chipName = section === undefined ? puzzle.unlocks_part : undefined;
  const loan = chipName ? loanLock(puzzle, progress) : null;
  const loaner = chipName ? progress.chips[chipName]?.loaner === true : false;

  const borrow = async () => {
    if (!chipName) return;
    if (
      !window.confirm(
        `Borrow the reference ${chipName} chip? It is free and opens the next puzzles. This puzzle stays open: pass it later to earn its points and use your own chip.`,
      )
    )
      return;
    try {
      const sol = await loadSolution(bundle, puzzle.id);
      const r = await record({
        type: 'chip_loaned',
        puzzle: puzzle.id,
        name: chipName,
        netlist: sol.circuit!,
      });
      setRefused(r.accepted ? null : 'The chip was not lent. Check the rule above.');
    } catch (e) {
      setRefused(`The chip was not lent: ${(e as Error).message}`);
    }
  };

  // No confirm box: the button names the cost, and a line after it says what was spent
  // (accessibility review: weighing a points question each time keeps learners from help).
  const [spent, setSpent] = useState<string | null>(null);
  const openHint = async (i: number, cost: number) => {
    const r = await record({ type: 'hint_opened', ...where, hint: i, cost });
    setRefused(r.accepted ? null : 'The hint did not open. Check your points.');
    setSpent(r.accepted ? `Hint ${i + 1} opened${cost > 0 ? `. −${cost} points` : ''}.` : null);
  };
  const buySolution = async () => {
    const cost = unit.solution?.cost ?? 0;
    const note = pp.passed
      ? ''
      : ' If you pass after you see it, the puzzle gets 1 star at most and no points.';
    if (!window.confirm(`The solution costs ${cost} points. You have ${balance}.${note} Open it?`))
      return;
    const r = await record({ type: 'solution_opened', ...where });
    if (r.accepted) setShowSolution(true);
    else setRefused('The solution did not open. Check the unlock rule and your points.');
  };

  return (
    <section className="help">
      <h2>Help</h2>
      {/* After a pass the hint offers step aside, so the next step stands alone (accessibility review #15). */}
      {!pp.passed && (
        <ol className="hints">
          {unit.hints.map((h, i) => (
            <li key={i} className={i < pp.hintsOpened ? 'open' : 'locked'}>
              {i < pp.hintsOpened ? (
                <RichText text={h.text} />
              ) : i === pp.hintsOpened ? (
                <>
                  <button
                    onClick={() => void openHint(i, h.cost)}
                    disabled={h.cost > balance || hintNeedsRun(pp, i, h.cost)}
                    title={h.cost > balance ? `You have ${balance} points.` : ''}
                  >
                    Open hint {i + 1} · {h.cost === 0 ? 'free' : `${h.cost} points`}
                  </button>
                  {hintNeedsRun(pp, i, h.cost) && (
                    <span className="note hint-guard">
                      Try hint {i} first: change your circuit and run the tests once more.
                    </span>
                  )}
                </>
              ) : (
                <span className="note">
                  Hint {i + 1} · {h.cost} points (open hint {i} first)
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {spent && (
        <p className="note" role="status">
          {spent}
        </p>
      )}
      {!pp.passed && next && next.cost > balance && <EarnTips current={puzzle.id} />}
      {unit.solution && (
        <div className="solution-row">
          {pp.solutionOpened && pp.rebuilding ? (
            <p className="note">The solution is hidden until you pass the rebuild.</p>
          ) : pp.solutionOpened ? (
            <button onClick={() => setShowSolution(true)}>Show the solution</button>
          ) : lock ? (
            <p className="note">
              Solution · {unit.solution.cost} points. {lock}
            </p>
          ) : (
            <button onClick={() => void buySolution()}>
              Unlock the solution · {unit.solution.cost} points
            </button>
          )}
        </div>
      )}
      {chipName && !pp.passed && (
        <div className="loan-row">
          {loaner ? (
            <p className="note">
              <span className="loaner-tag">Loaner</span> The reference {chipName} chip is in your
              parts bin. Pass this puzzle to use your own.
            </p>
          ) : loan === null ? (
            <button onClick={() => void borrow()}>Borrow the {chipName} chip · free</button>
          ) : (
            !progress.chips[chipName] && (
              <p className="note">
                Loaner {chipName} chip. {loan}
              </p>
            )
          )}
        </div>
      )}
      {pp.assisted && pp.passed && (
        <div className="assisted">
          <strong>Assisted.</strong> You passed with the solution open: 1 star at most, no points.
          {pp.rebuilding ? (
            <p className="note">Rebuild started. Pass again to remove the mark.</p>
          ) : (
            <p>
              <button onClick={onRebuild}>Rebuild from blank</button> Pass again without help to
              earn points and remove the mark.
            </p>
          )}
        </div>
      )}
      {refused && <p className="misconception">{refused}</p>}
      {showSolution && (
        <SolutionView
          lockId={unit.lockId}
          title={unit.title}
          onClose={() => setShowSolution(false)}
        />
      )}
      <p>{unit.puzzle.type !== 'lesson' && <LessonLink level={unit.puzzle.level} />}</p>
      <Notebook key={unit.puzzle.id} noteKey={`puzzle:${unit.puzzle.id}`} label="My note" />
      <p className="note">
        <a href={feedbackLink(unit.lockId)} title="Opens your email app with the puzzle id">
          Report a problem
        </a>
      </p>
    </section>
  );
}

/** A mailto link with the puzzle id and the game version filled in. */
function feedbackLink(lockId: string): string {
  const subject = `CPU Tutor: ${lockId}`;
  const body = `Puzzle: ${lockId}
What happened:

What I expected:

${errorReport()}
`;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
