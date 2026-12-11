/**
 * The review screen: the queue of due cards. Show the front,
 * then the answer, then rate it. A drill card (src/core/drill.ts) asks for a choice first; a
 * wrong choice counts as Again. The schedule and the points come from the event log
 * (src/core/review.ts); the current time only picks which cards are due now.
 */
import { useEffect, useState } from 'react';
import { ankiExport } from '../../core/anki.ts';
import { notesOf } from '../../core/events.ts';
import { dailyReviewIcs } from '../../core/calendar.ts';
import { drillVariant, type DrillVariant } from '../../core/drill.ts';
import { deriveLearner, weakPuzzles } from '../../core/learner.ts';
import {
  dueCards,
  REVIEW_DAILY_CAP,
  REVIEW_POINTS_RULE,
  reviewDay,
  SELF_RATED_DAILY_CAP,
} from '../../core/review.ts';
import { useSettings } from '../theme/settings.ts';
import { ScreenHeader } from './ScreenHeader.tsx';
import { EarnedLine } from './common.tsx';
import { download } from './download.ts';
import { RichText } from './RichText.tsx';
import { useGame } from './store.ts';

const RATINGS = [
  { rating: 1, label: 'Again', title: 'I did not know it' },
  { rating: 2, label: 'Hard', title: 'I knew it, but it was hard' },
  { rating: 3, label: 'Good', title: 'I knew it' },
  { rating: 4, label: 'Easy', title: 'I knew it at once' },
] as const;

const CONFIDENCE = [
  { value: 1, label: '1 · Guess' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 4, label: '4' },
  { value: 5, label: '5 · Sure' },
] as const;

/** The current time, for the due queue only. */
export const nowIso = () => new Date().toISOString();

/** The truth table of a drill variant; the hidden row shows "?". */
function DrillTable({ table }: { table: NonNullable<DrillVariant['table']> }) {
  return (
    <table className="drill-table">
      <thead>
        <tr>
          {table.inputs.map((n) => (
            <th key={n}>{n}</th>
          ))}
          <th>{table.output ?? 'OUT'}</th>
        </tr>
      </thead>
      <tbody>
        {table.rows.map((r, i) => (
          <tr key={i} className={r.out === null ? 'hidden-row' : undefined}>
            {r.values.map((v, j) => (
              <td key={j}>{v}</td>
            ))}
            <td>{r.out ?? '?'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ReviewScreen() {
  const bundle = useGame((s) => s.bundle)!;
  const events = useGame((s) => s.events);
  const progress = useGame((s) => s.progress);
  const record = useGame((s) => s.record);
  const open = useGame((s) => s.open);
  const [now, setNow] = useState(nowIso);
  /** The confidence the player chose; the answer shows after it. */
  const [confidence, setConfidence] = useState<1 | 2 | 3 | 4 | 5 | null>(null);
  const [lastSeq, setLastSeq] = useState<number | undefined>(undefined);
  /** Cards rated in this visit, for the progress strip. */
  const [done, setDone] = useState(0);
  /** A drill card: the choice the player picked. */
  const [picked, setPicked] = useState<number | null>(null);
  // The session length from the welcome questions: about 2 cards per minute.
  const session = useSettings((s) => s.settings.session);
  const [extra, setExtra] = useState(0);
  const sessionDone = done >= session * 2 + extra;

  // Cards of puzzles that teach a weak concept come first (after high-confidence errors).
  const queue = dueCards(progress.cards, now, weakPuzzles(deriveLearner(events, progress, bundle)));
  const current = queue[0];
  const card = current ? bundle.cards.find((c) => c.id === current.card) : undefined;
  const variant = card && current ? drillVariant(card, current.reviews) : null;
  /** The answer shows after the confidence, and for a drill card after a choice too. */
  const showAnswer = confidence !== null && (variant === null || picked !== null);
  const wrong = variant !== null && picked !== null && picked !== variant.answer;
  const paidToday = progress.reviewsPaid[reviewDay(now)] ?? 0;
  const deck = Object.values(progress.cards);
  const nextDue = deck.length > 0 ? deck.map((c) => c.due).sort()[0] : undefined;

  const rate = async (rating: 1 | 2 | 3 | 4) => {
    if (!current) return;
    const r = await record({
      type: 'card_reviewed',
      card: current.card,
      rating,
      ...(confidence !== null ? { confidence } : {}),
      ...(variant && picked !== null ? { answer: picked } : {}),
      points_rule: REVIEW_POINTS_RULE,
    });
    setLastSeq(r.event.seq);
    setDone((d) => d + 1);
    setConfidence(null);
    setPicked(null);
    setNow(nowIso());
  };

  // Keys: 1 to 5 choose the confidence, then 1 to 4 rate the card.
  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const n = Number(e.key);
      if (!Number.isInteger(n) || n < 1) return;
      if (confidence === null && n <= 5) setConfidence(n as 1 | 2 | 3 | 4 | 5);
      else if (!showAnswer && variant && n <= variant.choices.length) setPicked(n - 1);
      else if (showAnswer && n <= 4 && (!wrong || n === 1)) void rate(n as 1 | 2 | 3 | 4);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <main className="map review">
      <ScreenHeader title="Review">
        <button
          disabled={deck.length === 0}
          title="Save the cards in your deck as a file that Anki 2.1.55 or newer can import. Drill cards stay in the game."
          onClick={() =>
            download(
              'cpu-tutor-anki.txt',
              ankiExport(
                bundle.cards.filter((c) => progress.cards[c.id] !== undefined),
                (c) => notesOf(events)[`puzzle:${progress.cards[c.id]?.puzzle ?? ''}`],
              ),
              'text/plain',
            )
          }
        >
          Export to Anki
        </button>
        <button
          title="A file for your calendar app: a daily review slot at 19:00, from tomorrow"
          onClick={() => {
            const t = new Date(new Date().getTime() + 86_400_000);
            const day = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
            download('cpu-tutor-review.ics', dailyReviewIcs(day, '19:00', session));
          }}
        >
          Add to calendar
        </button>
      </ScreenHeader>
      <p className="note">
        {queue.length} card{queue.length === 1 ? '' : 's'} due · {deck.length} in your deck · review
        points today: {paidToday} of {REVIEW_DAILY_CAP} (a drill card pays when you pick right;
        self-rated cards pay up to {SELF_RATED_DAILY_CAP} a day)
      </p>
      {done + queue.length > 0 && (
        <ol className="review-strip" aria-label={`${done} of ${done + queue.length} cards done`}>
          {Array.from({ length: Math.min(done + queue.length, 40) }, (_, i) => (
            <li key={i} className={i < done ? 'done' : i === done ? 'now' : ''} />
          ))}
        </ol>
      )}
      <EarnedLine cause={lastSeq} />
      <RebuildTasks />
      {!current && (
        <div className="review-card">
          <p>No cards are due now.</p>
          {deck.length === 0 ? (
            <p className="note">Pass a puzzle to add its cards to your deck.</p>
          ) : (
            nextDue && (
              <p className="note">The next card is due {new Date(nextDue).toLocaleString()}.</p>
            )
          )}
          <button onClick={() => setNow(nowIso())}>Check again</button>
        </div>
      )}
      {current && sessionDone && (
        <div className="review-card">
          <p>
            Your {session}-minute session is done: {done} cards. {queue.length} more{' '}
            {queue.length === 1 ? 'is' : 'are'} due.
          </p>
          <button onClick={() => setExtra(done - session * 2 + 10)}>Review 10 more</button>{' '}
          <button onClick={() => open({ kind: 'map' })}>Back to the map</button>
        </div>
      )}
      {current && !sessionDone && (
        <div className="review-card" key={`${current.card}#${current.reviews}#${done}`}>
          <p className="note card-tag">
            {card?.type === 'error' ? 'mistake' : (card?.type ?? 'card')}
            {variant && ` · ${card?.front}`}
            {current.confidentError && ' · you were sure and wrong last time'}
          </p>
          <p className="front">
            <RichText
              text={
                variant?.prompt ??
                card?.front ??
                'This card is no longer in the game. Rate it to go on.'
              }
            />
          </p>
          {variant?.table && <DrillTable table={variant.table} />}
          {confidence === null ? (
            <>
              <p className="note">
                Answer in your head. How sure are you? Then see the answer. Keys: 1 to 5.
              </p>
              <div className="ratings confidence" role="group" aria-label="Confidence">
                {CONFIDENCE.map((c) => (
                  <button
                    key={c.value}
                    onClick={() => setConfidence(c.value)}
                    title={`Confidence ${c.value} of 5. Show the answer.`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </>
          ) : !showAnswer && variant ? (
            <>
              <p className="note">Confidence {confidence} of 5. Pick your answer.</p>
              <div className="ratings drill-choices" role="group" aria-label="Answer">
                {variant.choices.map((c, i) => (
                  <button key={c} onClick={() => setPicked(i)} title={`Answer: ${c} (${i + 1})`}>
                    {c} <kbd aria-hidden="true">{i + 1}</kbd>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className={`back${variant ? (wrong ? ' drill-wrong' : ' drill-right') : ''}`}>
                {variant && (
                  <p className="drill-verdict">
                    {wrong
                      ? `Not quite. You picked ${variant.choices[picked!]}. The answer is ${variant.choices[variant.answer]}.`
                      : `Correct: ${variant.choices[variant.answer]}.`}
                  </p>
                )}
                <RichText text={variant ? variant.explain : (card?.back ?? '')} />
              </div>
              <p className="note">
                Confidence {confidence} of 5.{' '}
                {wrong ? 'A wrong answer counts as Again.' : 'How well did you know it?'}
              </p>
              <div className="ratings">
                {RATINGS.map((r) => (
                  <button
                    className={`rate-${r.label.toLowerCase()}`}
                    key={r.rating}
                    disabled={wrong && r.rating !== 1}
                    onClick={() => void rate(r.rating)}
                    title={`${r.title} (${r.rating})`}
                  >
                    {r.label} <kbd aria-hidden="true">{r.rating}</kbd>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </main>
  );
}

/**
 * Rebuild tasks: puzzles passed with the worked solution open. A
 * rebuild from a blank canvas removes the assisted mark and earns points.
 */
function RebuildTasks() {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const open = useGame((s) => s.open);
  const tasks = Object.entries(progress.puzzles).flatMap(([key, pp]) => {
    if (!pp.assisted || !pp.passed) return [];
    const [id, section] = key.split('#') as [string, string | undefined];
    const p = bundle.puzzles.find((x) => x.id === id);
    if (!p) return [];
    const title = section
      ? `${p.title}: ${p.sections?.find((x) => x.id === section)?.title ?? section}`
      : p.title;
    return [{ key, id, section, title }];
  });
  if (tasks.length === 0) return null;
  return (
    <section className="rebuild-tasks" aria-label="Rebuild tasks">
      <h2>Rebuild from blank</h2>
      <p className="note">
        You passed these with the solution open. Build each again without help: +
        {bundle.economy.rebuild} points, and the assisted mark goes.
      </p>
      <ul>
        {tasks.map((t) => (
          <li key={t.key}>
            <button
              className="link"
              onClick={() =>
                open({
                  kind: 'puzzle',
                  id: t.id,
                  ...(t.section !== undefined ? { section: t.section } : {}),
                })
              }
            >
              {t.title}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
