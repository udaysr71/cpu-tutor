/**
 * Profile and stats: the learner model (mastery, weak areas, error log), per-puzzle results, hint
 * and solution use, the points ledger, export.
 */
import { useState } from 'react';
import { deriveLearner, WEAK_BELOW } from '../../core/learner.ts';
import { computeStats } from '../../core/stats.ts';
import { canonicalJson } from '../../storage/index.ts';
import { download } from './download.ts';
import { RichText } from './RichText.tsx';
import { hasStars } from './common.tsx';
import { useGame } from './store.ts';
import { streakOf } from '../../core/streak.ts';
import { ScreenHeader } from './ScreenHeader.tsx';
import { rankOf, xpOf } from '../../core/xp.ts';

/** A concept or error id as words: "universal-gate" → "universal gate". */
const words = (id: string) => id.replace(/-/g, ' ');

const REASON_TEXT: Record<string, string> = {
  start: 'Start',
  pass: 'Passes',
  stars: 'Stars',
  no_fail: 'No failed run',
  no_paid_hint: 'No paid hint',
  side_quest: 'Side quests',
  rebuild: 'Rebuilds',
  review: 'Reviews',
  hint: 'Hints',
  solution: 'Solutions',
};

export function StatsScreen() {
  const bundle = useGame((s) => s.bundle)!;
  const events = useGame((s) => s.events);
  const progress = useGame((s) => s.progress);
  const open = useGame((s) => s.open);
  const [note, setNote] = useState<string | null>(null);
  const stats = computeStats(events, bundle);
  const text = () => canonicalJson(stats);
  const learner = deriveLearner(events, progress, bundle);
  const title = (id: string) => bundle.puzzles.find((p) => p.id === id)?.title ?? id;
  const starredUnit = (id: string, section?: string) => {
    const pz = bundle.puzzles.find((x) => x.id === id);
    return pz !== undefined && hasStars(pz, section);
  };

  return (
    <main className="map stats-screen">
      <ScreenHeader title="Stats">
        <button onClick={() => download('cpu-tutor-stats.json', text())}>Export stats</button>
        <button onClick={() => open({ kind: 'poster' })}>Progress poster</button>
        <button
          onClick={() =>
            void navigator.clipboard.writeText(text()).then(
              () => setNote('Stats copied.'),
              () => setNote('Copy failed. Use Export stats.'),
            )
          }
        >
          Copy stats
        </button>
      </ScreenHeader>
      <p className="note">
        Stats stay on this device. Export them to send them to the game author. They hold no
        personal data.
      </p>
      {note && <p className="note">{note}</p>}
      <h2>Mastery</h2>
      {learner.mastery.length === 0 ? (
        <p className="note">Run tests on a puzzle to start your mastery map.</p>
      ) : (
        <>
          <p className="note">
            Mastery of each concept, from 0 to 100 %. A pass on the first try with no hints counts
            most. Card reviews and mastery checks count too. Below {WEAK_BELOW * 100} %, a concept
            is next to practise.
          </p>
          <table className="stats mastery-map">
            <tbody>
              {learner.mastery.map((m) => {
                const pct = Math.round(m.mastery * 100);
                const weak = m.mastery < WEAK_BELOW;
                return (
                  <tr key={m.concept} className={weak ? 'weak' : undefined}>
                    <td>{words(m.concept)}</td>
                    <td>
                      <meter min={0} max={100} low={WEAK_BELOW * 100} optimum={100} value={pct} />
                    </td>
                    <td className="num">{pct} %</td>
                    <td>{weak ? <span className="practise">Next to practise</span> : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {learner.practise.length === 0 ? (
            <p>Next to practise: nothing now.</p>
          ) : (
            <>
              <h3>Next to practise</h3>
              <ul className="practise-list">
                {learner.practise.map((x) => (
                  <li key={x.concept}>
                    <span>{words(x.concept)}</span>
                    {x.puzzles.length === 0 ? (
                      <span className="note"> · review its cards</span>
                    ) : (
                      x.puzzles.map((id) => (
                        <button key={id} onClick={() => open({ kind: 'puzzle', id })}>
                          {title(id)}
                        </button>
                      ))
                    )}
                  </li>
                ))}
              </ul>
              <p className="note">Its due cards also come first in your review.</p>
            </>
          )}
        </>
      )}
      <h2>Error log</h2>
      {learner.errors.length === 0 ? (
        <p className="note">No known mistake has shown in your circuits yet.</p>
      ) : (
        <table className="stats error-log">
          <thead>
            <tr>
              <th>Mistake</th>
              <th>Times</th>
              <th>Puzzles</th>
            </tr>
          </thead>
          <tbody>
            {learner.errors.map((x) => (
              <tr key={x.type}>
                <td>{bundle.errors.find((e) => e.id === x.type)?.name ?? words(x.type)}</td>
                <td className="num">{x.count}</td>
                <td>{x.puzzles.map(title).join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {learner.confidentErrors.length > 0 && (
        <>
          <h2>Sure but wrong</h2>
          <p className="note">
            You were sure of these cards and got them wrong. They come first in your next review.
          </p>
          <ul className="confident-errors">
            {learner.confidentErrors.map((id) => (
              <li key={id}>
                <RichText text={bundle.cards.find((c) => c.id === id)?.front ?? id} />
              </li>
            ))}
          </ul>
        </>
      )}
      <h2>Points</h2>
      <p>
        Balance {stats.points.balance} · earned {stats.points.earned} · spent {stats.points.spent}
      </p>
      <table className="stats">
        <tbody>
          {Object.entries(stats.points.by_reason).map(([r, v]) => (
            <tr key={r}>
              <td>{REASON_TEXT[r] ?? r}</td>
              <td className="num">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {progress.ledgerProblems.length === 0 ? (
        <p className="note">Points check: every change matches the rules.</p>
      ) : (
        <div className="warn-box">
          <strong>Points check failed.</strong>
          <ul>
            {progress.ledgerProblems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      <h2>Reviews</h2>
      <p>
        {stats.reviews.deck} cards in the deck · {stats.reviews.done} reviews · again{' '}
        {stats.reviews.ratings['1']}, hard {stats.reviews.ratings['2']}, good{' '}
        {stats.reviews.ratings['3']}, easy {stats.reviews.ratings['4']}
      </p>
      <ReviewStreak />
      <h2>Puzzles</h2>
      <table className="stats">
        <thead>
          <tr>
            <th>Puzzle</th>
            <th>Runs</th>
            <th>Failed</th>
            <th title="Runs that could not test the circuit, for example a pin with no wire">
              Not testable
            </th>
            <th>Hints</th>
            <th>Solution</th>
            <th>Stars</th>
            <th>Gates</th>
            <th>Time to pass</th>
          </tr>
        </thead>
        <tbody>
          {stats.puzzles.map((p) => (
            <tr key={p.section === undefined ? p.id : `${p.id}#${p.section}`}>
              <td>
                {title(p.id)}
                {p.section !== undefined && ` · ${p.section}`}
                {p.assisted && ' (assisted)'}
              </td>
              <td className="num">{p.runs}</td>
              <td className="num">{p.failed_runs}</td>
              <td className="num">{p.invalid_runs}</td>
              <td className="num">{p.hints_opened}</td>
              <td>{p.solution_opened ? 'yes' : '–'}</td>
              <td>
                {!p.passed ? '–' : starredUnit(p.id, p.section) ? '★'.repeat(p.stars) : 'passed'}
              </td>
              <td className="num">{p.best_gates ?? '–'}</td>
              <td className="num">
                {p.seconds_to_pass === null
                  ? '–'
                  : `${Math.floor(p.seconds_to_pass / 60)} min ${p.seconds_to_pass % 60} s`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}

function ReviewStreak() {
  const bundle = useGame((s) => s.bundle)!;
  const events = useGame((s) => s.events);
  const progress = useGame((s) => s.progress);
  const st = streakOf(events, bundle);
  const rank = rankOf(xpOf(progress));
  return (
    <p>
      Longest review streak: {st.longest} day{st.longest === 1 ? '' : 's'} · streak freezes left:{' '}
      {st.freezes} (one for each finished level) · rank {rank.name}, {rank.xp} XP
    </p>
  );
}
