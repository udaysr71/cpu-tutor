/** The level map: every puzzle in play order, its stars, and whether it is open. */
import { useRef, useState, type CSSProperties } from 'react';
import { dailyHistory, dailyOpen, localDate } from '../../core/daily.ts';
import { deriveLearner } from '../../core/learner.ts';
import { isOpen, puzzleProgress } from '../../core/progress.ts';
import { dueCards } from '../../core/review.ts';
import { SaveFileError } from '../../storage/index.ts';
import { download } from './download.ts';
import { Balance } from './Balance.tsx';
import { hasStars, Stars } from './common.tsx';
import { useGame } from './store.ts';
import { CpuDie } from './CpuDie.tsx';
import { chipTag, levelLabel } from './phases.ts';
import { ThemeSwitch } from '../theme/ThemeSwitch.tsx';
import { rankOf } from '../../core/xp.ts';
import { Welcome } from './Welcome.tsx';
import { lastCopy } from './profiles.ts';
import { firstTryStreak, optimizeOffer } from '../../core/adapt.ts';

export function MapScreen() {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const events = useGame((s) => s.events);
  const persistent = useGame((s) => s.persistent);
  const open = useGame((s) => s.open);
  const fileInput = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState<string | null>(null);

  const onImport = async (file: File) => {
    if (!window.confirm('Import replaces all progress on this device. Continue?')) return;
    try {
      await useGame.getState().importSave(await file.text());
      setNote('Progress imported.');
    } catch (e) {
      setNote(e instanceof SaveFileError ? e.message : `Import failed: ${(e as Error).message}`);
    }
  };

  const levels = [...new Set(bundle.puzzles.map((p) => p.level))];

  const chips = Object.keys(progress.chips).sort();
  // The current time only picks which cards are due now.
  const due = dueCards(progress.cards, new Date().toISOString()).length;
  // The puzzle to play now: the first open puzzle that is not passed, lent or skipped.
  const now = bundle.puzzles.find((p) => {
    const pp = puzzleProgress(progress, p.id);
    return (
      isOpen(p, progress) &&
      !pp.passed &&
      !pp.loaned &&
      !progress.skipped.includes(p.id) &&
      !progress.earlyBosses.includes(p.id)
    );
  });
  const built = bundle.puzzles.filter((p) => puzzleProgress(progress, p.id).passed).length;
  // Next to practise: a puzzle that teaches the weakest concept (not the one to play now).
  const practise = deriveLearner(events, progress, bundle)
    .practise.map((x) => ({ concept: x.concept, id: x.puzzles.find((id) => id !== now?.id) }))
    .find((x) => x.id !== undefined);
  const practisePuzzle = practise ? bundle.puzzles.find((p) => p.id === practise.id) : undefined;
  const rank = rankOf(progress);
  // A locked chip says what opens it (DESIGN.md section 6): the first puzzle it waits for.
  const opensWhen = (p: (typeof bundle.puzzles)[number]) => {
    const wait = (p.requires ?? [])
      .map((id) => bundle.puzzles.find((x) => x.id === id))
      .find((x) => x && !puzzleProgress(progress, x.id).passed);
    return wait ? `Opens when you pass ${wait.title}.` : 'Pass the puzzles before it first.';
  };
  // After 3 first-try passes in a row, offer stars to win on an earlier puzzle.
  const optimize = firstTryStreak(events) >= 3 ? optimizeOffer(bundle.puzzles, progress) : null;
  // A weekly reminder to keep a copy (display only: it decides no result).
  const copied = lastCopy(useGame.getState().profile);
  const copyAgeDays = copied
    ? Math.floor((new Date().getTime() - Date.parse(copied)) / 86_400_000)
    : null;
  const remindCopy = built >= 3 && (copyAgeDays === null || copyAgeDays >= 7);
  // No review streak on the map: the game has no streak pressure (DESIGN.md section 12; game
  // designer review #15). The Stats screen still shows review history.
  const dailyReady = dailyOpen(bundle.review.daily.requires, progress);
  // The local date only says whether today's daily puzzle is solved.
  const dailyDone =
    dailyReady && dailyHistory(events).some((d) => d.date === localDate(new Date()) && d.passed);
  return (
    <main className="map home">
      <header className="map-head">
        <div className="wordmark" aria-hidden="true">
          <span className="wm-chip">
            <span />
          </span>
        </div>
        <h1>CPU Tutor</h1>
        <nav className="map-actions" aria-label="Screens">
          <button
            className={due > 0 ? 'due' : ''}
            onClick={() => open({ kind: 'review' })}
            title="Review your cards"
          >
            Review{due > 0 ? ` (${due} due)` : ''}
          </button>
          <button
            onClick={() => open({ kind: 'daily' })}
            title={
              dailyReady
                ? 'A new 3-input puzzle each day'
                : 'Not open yet: the screen says which puzzle opens it'
            }
          >
            Daily puzzle{dailyDone ? ' ✓' : ''}
          </button>
          <button onClick={() => open({ kind: 'codex' })}>Codex</button>
          <button onClick={() => open({ kind: 'achievements' })}>Achievements</button>
          <button onClick={() => open({ kind: 'stats' })}>Stats</button>
          <button onClick={() => open({ kind: 'sandbox' })}>Sandbox</button>
          <button onClick={() => open({ kind: 'parts' })}>Parts bin</button>
        </nav>
        {/* Row 1 tools: help, settings and the save file. */}
        <div className="map-tools">
          <button onClick={() => open({ kind: 'help' })}>Help</button>
          <button onClick={() => open({ kind: 'settings' })}>Settings</button>
          <details className="save-menu">
            <summary title="Save file tools">Save file</summary>
            <div className="save-menu-items">
              <button
                onClick={() => download('cpu-tutor-save.json', useGame.getState().exportSave())}
                title="Save all progress to a file"
              >
                Export save
              </button>
              <button onClick={() => fileInput.current?.click()} title="Load progress from a file">
                Import save
              </button>
            </div>
          </details>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void onImport(f);
            }}
          />
        </div>
        <Balance />
        <ThemeSwitch />
      </header>
      {!persistent && (
        <p className="warn-box">
          This browser cannot store progress. Export a save file before you close the page.
        </p>
      )}
      {note && <p className="note">{note}</p>}
      {built === 0 && <Welcome />}
      {remindCopy && (
        <p className="note copy-reminder">
          {copyAgeDays === null
            ? 'Your progress is only in this browser.'
            : `Your last copy is ${copyAgeDays} days old.`}{' '}
          <button onClick={() => open({ kind: 'settings' })}>Keep a copy</button>
        </p>
      )}
      <section className="hero">
        <div className="hero-text">
          <p className="hero-title">Build a computer from one gate.</p>
          <p className="hero-facts">
            Rank: {rank.name} · {rank.xp} XP
            {rank.next ? ` · pass the ${rank.next.level} boss to become ${rank.next.name}` : ''}
          </p>
          {built === 0 && (
            <p className="hero-sub">
              Each puzzle gives you a new part. Pack it as a chip, then use it to build the next
              one.
            </p>
          )}
          {now && (
            <button
              className="primary go"
              onClick={() => open({ kind: 'puzzle', id: now.id })}
              title={`Open ${now.title}`}
            >
              <span>Play: {now.title}</span>
              <span className="go-arrow" aria-hidden="true">
                →
              </span>
            </button>
          )}
          {optimize && (
            <p className="practise-line">
              Three first-try passes in a row.{' '}
              <button onClick={() => open({ kind: 'puzzle', id: optimize.id })}>
                Try for 3 stars on {optimize.title}
              </button>
            </p>
          )}
          {practise && practisePuzzle && (
            <p className="practise-line">
              Next to practise: {practise.concept.replace(/-/g, ' ')}.{' '}
              <button
                onClick={() => open({ kind: 'puzzle', id: practisePuzzle.id })}
                title={`Play ${practisePuzzle.title} again`}
              >
                Practise with {practisePuzzle.title}
              </button>
            </p>
          )}
        </div>
        <div className="hero-art">
          <CpuDie />
        </div>
      </section>
      {levels.map((level, li) => {
        const ps = bundle.puzzles.filter((p) => p.level === level);
        // Lessons are read, not built: the count is of puzzles only.
        const parts = ps.filter((p) => p.type !== 'lesson');
        const done = parts.filter((p) => puzzleProgress(progress, p.id).passed).length;
        const nextHere = ps.find(
          (p) => isOpen(p, progress) && !puzzleProgress(progress, p.id).passed,
        );
        const anyOpen = ps.some((p) => isOpen(p, progress));
        // The copper trace fills up to the last chip that is built.
        const lastDone = ps.reduce(
          (m, p, i) => (puzzleProgress(progress, p.id).passed ? i : m),
          -1,
        );
        const fill = ps.length < 2 ? 0 : Math.max(0, lastDone) / (ps.length - 1);
        return (
          <section key={level} className="level">
            <div className="level-head">
              <h2>{levelLabel(level)}</h2>
              {done === parts.length && (
                <button
                  className="link level-summary"
                  onClick={() => open({ kind: 'level', level })}
                  title={`What you built and learned in ${level}`}
                >
                  Level summary
                </button>
              )}
              <p className="level-status">
                {done} of {parts.length} solved
                {nextHere
                  ? ` · next: ${nextHere.title}`
                  : done === parts.length
                    ? ' · all solved'
                    : !anyOpen && li > 0
                      ? ` · opens when you finish ${levels[li - 1]}`
                      : ''}
              </p>
            </div>
            <ol className="puzzles" style={{ '--fill': fill, '--n': ps.length } as CSSProperties}>
              {ps.map((p) => {
                const pp = puzzleProgress(progress, p.id);
                const openNow = isOpen(p, progress);
                const state = !openNow
                  ? 'locked'
                  : pp.passed
                    ? 'passed'
                    : p === now
                      ? 'now'
                      : 'open';
                return (
                  <li key={p.id}>
                    <button
                      className={`puzzle-card ${state} ${p.sections ? 'boss' : ''}`}
                      aria-disabled={!openNow || undefined}
                      onClick={() => openNow && open({ kind: 'puzzle', id: p.id })}
                      title={openNow ? `Open ${p.title}` : opensWhen(p)}
                    >
                      <span className="pkg-slot" aria-hidden="true">
                        <span className="pkg">
                          <span className="pkg-tag">{chipTag(p)}</span>
                        </span>
                      </span>
                      <span className="puzzle-title">{p.title}</span>
                      <span className="puzzle-meta">
                        {!openNow ? (
                          <>
                            <svg
                              className="lock"
                              viewBox="0 0 16 16"
                              width="14"
                              height="14"
                              aria-hidden="true"
                            >
                              <rect x="3" y="7" width="10" height="7" rx="1.5" />
                              <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
                            </svg>
                            <span className="sr-only">Locked. {opensWhen(p)}</span>
                          </>
                        ) : pp.passed ? (
                          <>
                            {hasStars(p) ? <Stars n={pp.bestStars} /> : 'Passed'}
                            {pp.assisted ? ' · assisted' : ''}
                          </>
                        ) : progress.skipped.includes(p.id) ? (
                          'Skipped · play for points'
                        ) : pp.loaned ? (
                          'Loaner chip · not built'
                        ) : p.sections ? (
                          `${progress.earlyBosses.includes(p.id) ? 'Skip test' : 'Boss'} · ${
                            p.sections.filter((s) => puzzleProgress(progress, p.id, s.id).passed)
                              .length
                          } of ${p.sections.length}`
                        ) : p.type === 'optimize' ? (
                          'Optimize'
                        ) : p.type === 'worked' ? (
                          'Worked example'
                        ) : p.type === 'debug' ? (
                          'Find the bug'
                        ) : p.start_circuit ? (
                          'Wire the parts'
                        ) : (
                          'Build'
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
      <section className="level chips-tray">
        <h2>Chips you built</h2>
        {chips.length > 0 ? (
          <ul className="tray">
            {chips.map((c) => (
              <li
                key={c}
                className={`tray-chip ${progress.chips[c]?.loaner ? 'loaner' : ''}`}
                title={progress.chips[c]?.loaner ? 'A loaner: the reference chip' : undefined}
              >
                {c}
                {progress.chips[c]?.loaner && <span className="loaner-tag">Loaner</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="note">Pass a puzzle and pack it as a chip.</p>
        )}
      </section>
    </main>
  );
}
