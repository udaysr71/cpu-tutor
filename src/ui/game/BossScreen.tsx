/**
 * The boss screen: the boss sections, each with its own tests and help,
 * then the 5-question mastery check. A failed check points to the puzzles to repair.
 */
import { useState, type CSSProperties } from 'react';
import { answerHash, gradeMastery, MASTERY_PASS } from '../../core/mastery.ts';
import { backupNow } from './backup.ts';
import { isOpen, puzzleProgress } from '../../core/progress.ts';
import type { PublicPuzzle } from '../../engine/index.ts';
import { Balance } from './Balance.tsx';
import { EarnedLine, hasStars, useOpenedOnce } from './common.tsx';
import { HelpPanel } from './HelpPanel.tsx';
import { ThemeSwitch } from '../theme/ThemeSwitch.tsx';
import { RichText } from './RichText.tsx';
import { useGame } from './store.ts';
import { unitOf } from './unit.ts';

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

function MasteryCheck({ boss }: { boss: PublicPuzzle }) {
  const bundle = useGame((s) => s.bundle)!;
  const events = useGame((s) => s.events);
  const record = useGame((s) => s.record);
  const open = useGame((s) => s.open);
  const questions = boss.mastery_check ?? [];
  const [answers, setAnswers] = useState<(number | null)[]>(() => questions.map(() => null));
  const last = [...events]
    .reverse()
    .find((e) => e.type === 'mastery_answered' && e.puzzle === boss.id);
  const result =
    last?.type === 'mastery_answered'
      ? gradeMastery(boss, bundle.solution_salt, last.answers)
      : null;
  // Questions the last submission got wrong, and the puzzles that teach their concepts.
  const wrong =
    last?.type === 'mastery_answered' && result && !result.passed
      ? questions.filter(
          (q, i) =>
            answerHash(bundle.solution_salt, boss.id, q.id, last.answers[i] ?? -1) !==
            q.answer_hash,
        )
      : [];
  const repair = bundle.puzzles.filter(
    (p) => p.id !== boss.id && wrong.some((q) => q.concept && p.concepts.includes(q.concept)),
  );
  const complete = answers.every((a) => a !== null);

  const submit = () => {
    if (!complete) return;
    const sent = answers as number[];
    void record({ type: 'mastery_answered', puzzle: boss.id, answers: sent }).then(() => {
      // A finished level: write the backup file if the player chose a folder (no prompt here).
      if (gradeMastery(boss, bundle.solution_salt, sent).passed)
        void backupNow(false).catch(() => undefined);
    });
    setAnswers(questions.map(() => null));
  };

  return (
    <section className="mastery">
      <h2>Mastery check</h2>
      <p>
        Answer all {questions.length} questions. Get {MASTERY_PASS} of {questions.length} right to
        pass.
      </p>
      {result && (
        <div className={result.passed ? 'result' : 'assisted'}>
          <p>
            <strong>
              {result.correct} of {result.total} right.
            </strong>{' '}
            {result.passed ? 'You passed the mastery check.' : `You need ${MASTERY_PASS}.`}
          </p>
          {result.passed && (
            <button className="primary" onClick={() => open({ kind: 'level', level: boss.level })}>
              Level summary
            </button>
          )}
          {!result.passed && wrong.length > 0 && (
            <p>
              Check these questions again: {wrong.map((q) => questions.indexOf(q) + 1).join(', ')}.
            </p>
          )}
          {repair.length > 0 && (
            <p>
              Repair:{' '}
              {repair.map((p, i) => (
                <span key={p.id}>
                  {i > 0 && ', '}
                  <button className="link" onClick={() => open({ kind: 'puzzle', id: p.id })}>
                    {p.title}
                  </button>
                </span>
              ))}
            </p>
          )}
          {result.passed && <EarnedLine cause={last?.seq} />}
        </div>
      )}
      <ol className="questions">
        {questions.map((q, qi) => (
          <li key={q.id}>
            <p>
              <RichText text={q.question} />
            </p>
            {q.choices.map((c, ci) => (
              <label key={ci} className="choice">
                <input
                  type="radio"
                  name={`${boss.id}-${q.id}`}
                  checked={answers[qi] === ci}
                  onChange={() => setAnswers((a) => a.map((x, i) => (i === qi ? ci : x)))}
                />{' '}
                <RichText text={c} />
              </label>
            ))}
          </li>
        ))}
      </ol>
      <button
        className="primary"
        disabled={!complete}
        onClick={submit}
        title={complete ? 'Grade your answers' : 'Answer every question first'}
      >
        Submit answers
      </button>
    </section>
  );
}

export function BossScreen({ puzzle }: { puzzle: PublicPuzzle }) {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const open = useGame((s) => s.open);
  useOpenedOnce(puzzle);
  const sections = puzzle.sections ?? [];
  const passedCount = sections.filter(
    (s) => puzzleProgress(progress, puzzle.id, s.id).passed,
  ).length;
  const allPassed = passedCount === sections.length;
  const boss = puzzleProgress(progress, puzzle.id);
  const i = bundle.puzzles.findIndex((p) => p.id === puzzle.id);
  const next = bundle.puzzles[i + 1] ?? null;
  const unit = unitOf(puzzle)!;

  return (
    <main className="boss-screen">
      <header className="brief">
        <button onClick={() => open({ kind: 'map' })} title="Back to the map">
          ← Map
        </button>
        <div className="brief-text">
          <h1>{puzzle.title}</h1>
          <p>
            <RichText text={puzzle.brief} />
          </p>
        </div>
        <Balance />
        <ThemeSwitch />
      </header>
      <div className="boss-body">
        {progress.earlyBosses.includes(puzzle.id) && !boss.passed && (
          <p className="note skip-note">
            <strong>Skip test.</strong> You can try this boss now, before the puzzles of its level.
            Use the parts you have. Pass it to open the next level and borrow the chips of the
            puzzles you skip. You can play those puzzles later for points.
          </p>
        )}
        <section>
          <h2>
            Sections · {passedCount} of {sections.length} passed
          </h2>
          <ol
            className="puzzles sections"
            style={
              {
                '--n': sections.length,
                '--fill':
                  sections.length < 2 ? 0 : Math.max(0, passedCount - 1) / (sections.length - 1),
              } as CSSProperties
            }
          >
            {sections.map((s, k) => {
              const sp = puzzleProgress(progress, puzzle.id, s.id);
              return (
                <li key={s.id}>
                  <button
                    className={`puzzle-card ${sp.passed ? 'passed' : 'open'}`}
                    onClick={() => open({ kind: 'puzzle', id: puzzle.id, section: s.id })}
                    title={`Open ${s.title}`}
                  >
                    <span className="pkg" aria-hidden="true">
                      <span className="pkg-tag">{`S${k + 1}`}</span>
                    </span>
                    <span className="puzzle-title">{s.title}</span>
                    <span className="puzzle-meta">
                      {sp.passed
                        ? (hasStars(puzzle, s.id) ? stars(sp.bestStars) : 'Passed') +
                          (sp.assisted ? ' · assisted' : '')
                        : sp.runs > 0
                          ? 'In progress'
                          : 'Build'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
        {boss.passed && (
          <section className="result">
            <h2 className="stamp-head">Boss cleared</h2>
            {hasStars(puzzle) && (
              <p>Stars: {stars(boss.bestStars)} (the lowest of your sections)</p>
            )}
            {puzzle.why_it_works && (
              <p className="why">
                <RichText text={puzzle.why_it_works} />
              </p>
            )}
            {puzzle.real_world && (
              <p>
                <RichText text={puzzle.real_world} />
              </p>
            )}
            {next && isOpen(next, progress) ? (
              <button className="primary" onClick={() => open({ kind: 'puzzle', id: next.id })}>
                Next: {next.title}
              </button>
            ) : (
              !next && <p className="note">You passed the last puzzle.</p>
            )}
          </section>
        )}
        {allPassed ? (
          <MasteryCheck boss={puzzle} />
        ) : (
          <p className="note">Pass every section to open the mastery check.</p>
        )}
        <HelpPanel unit={unit} onRebuild={() => undefined} />
      </div>
    </main>
  );
}
