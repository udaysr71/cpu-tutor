/**
 * The daily puzzle (src/core/daily.ts): one 3-input function per local date, built from NAND and
 * the player's chips in the fewest gates. Each run is a daily_attempt event; the history of
 * personal bests comes from the log. No points.
 */
import { useEffect, useMemo, useState } from 'react';
import { chipLibrary } from '../../core/chips.ts';
import { dailyHistory, dailyOpen, dailySpec, localDate } from '../../core/daily.ts';
import type { DailyAttemptEvent } from '../../core/events.ts';
import { puzzleDoc, stripView, type ChipSpec, type Doc } from '../workbench/doc.ts';
import { useWorkbench } from '../workbench/store.ts';
import type { GradeResult } from '../workbench/useSimulation.ts';
import { Workbench } from '../workbench/Workbench.tsx';
import { Balance } from './Balance.tsx';
import { restoreLayout } from './PuzzleScreen.tsx';
import { RichText } from './RichText.tsx';
import { useGame } from './store.ts';
import { ScreenHeader } from './ScreenHeader.tsx';
import { ThemeSwitch } from '../theme/ThemeSwitch.tsx';

/** How long the canvas must be still before its draft is saved (ms). */
const DRAFT_DELAY = 400;
/** Days of history to list. */
const HISTORY_DAYS = 7;

const draftKey = (date: string) => `daily:${date}`;

function parse(text: string | undefined): unknown {
  if (text === undefined) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function DailyScreen() {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const open = useGame((s) => s.open);
  // The one use of the date that picks content (CLAUDE.md rule 3): fixed while the screen is open.
  const [date] = useState(() => localDate(new Date()));
  const isOpenNow = dailyOpen(bundle.review.daily.requires, progress);
  const chipKey = Object.keys(progress.chips).sort().join(',');
  const spec = useMemo(() => dailySpec(date, chipKey ? chipKey.split(',') : []), [date, chipKey]);

  const back = (
    <button onClick={() => open({ kind: 'map' })} title="Back to the map">
      ← Map
    </button>
  );
  if (!isOpenNow) {
    const names = bundle.review.daily.requires
      .map((id) => bundle.puzzles.find((p) => p.id === id)?.title ?? id)
      .join(', ');
    return (
      <main className="map">
        <ScreenHeader title="Daily puzzle" />
        <p>
          Each day brings one new 3-input puzzle, the same for every player on that date. It opens
          when you pass {names}.
        </p>
      </main>
    );
  }
  return <DailyBody date={date} spec={spec} back={back} />;
}

function DailyBody({
  date,
  spec,
  back,
}: {
  date: string;
  spec: ReturnType<typeof dailySpec>;
  back: React.ReactNode;
}) {
  const bundle = useGame((s) => s.bundle)!;
  const record = useGame((s) => s.record);

  // Set up the workbench for the date: the draft first, then the last tested layout.
  useEffect(() => {
    const { progress, events, drafts } = useGame.getState();
    const fresh = puzzleDoc(spec.pins);
    const last = [...events]
      .reverse()
      .find(
        (e): e is DailyAttemptEvent & { seq: number; at: string } =>
          e.type === 'daily_attempt' && e.date === date,
      );
    const chips: ChipSpec[] = Object.values(progress.chips)
      .filter((c) => spec.allowed_parts.includes(c.name))
      .map((c) => ({ name: c.name, inputs: c.inputs, outputs: c.outputs }));
    useWorkbench.getState().setup({
      doc:
        restoreLayout(parse(drafts[draftKey(date)]), fresh) ??
        restoreLayout(last?.layout, fresh) ??
        fresh,
      spec,
      allowed: spec.allowed_parts,
      chips,
      library: chipLibrary(progress.chips),
      netlists: bundle.netlists,
      errorNames: {},
    });
  }, [spec, date, bundle]);

  // Draft autosave, as in a puzzle.
  useEffect(() => {
    const save = () =>
      useGame
        .getState()
        .saveDraft(draftKey(date), JSON.stringify(stripView(useWorkbench.getState().doc)));
    let seen = useWorkbench.getState().doc;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = useWorkbench.subscribe((st) => {
      if (st.doc === seen) return;
      seen = st.doc;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        save();
      }, DRAFT_DELAY);
    });
    return () => {
      unsubscribe();
      if (timer) {
        clearTimeout(timer);
        save();
      }
    };
  }, [date]);

  const onGraded = (res: GradeResult, doc: Doc) => {
    if (!res.report) return;
    void record({
      type: 'daily_attempt',
      date,
      status: res.report.status,
      gate_count: res.report.gateCount,
      depth: res.report.depth,
      netlist: res.netlist,
      layout: stripView(doc),
    });
  };

  return (
    <main className="puzzle">
      <header className="brief">
        {back}
        <div className="brief-text">
          <h1>Daily puzzle · {date}</h1>
          <p>
            <RichText text={bundle.review.daily.brief} />
          </p>
        </div>
        <Balance />
        <ThemeSwitch />
      </header>
      <Workbench
        key={draftKey(date)}
        name="daily"
        onGraded={onGraded}
        panel={<DailyPanel date={date} />}
        help={
          <p className="note daily-tip">
            Tip: <RichText text={bundle.review.daily.tip} />
          </p>
        }
      />
    </main>
  );
}

function DailyPanel({ date }: { date: string }) {
  const events = useGame((s) => s.events);
  const history = dailyHistory(events);
  const today = history.find((d) => d.date === date);
  const past = history.filter((d) => d.date !== date && d.passed).slice(0, HISTORY_DAYS);
  return (
    <section className="result daily-result">
      {today?.passed ? (
        <>
          <h2 className="stamp-head">Solved</h2>
          <p>
            Your best today: {today.bestGates} NAND
            {today.bestDepth !== null && ` · slowest path ${today.bestDepth}`}. Try fewer gates.
          </p>
        </>
      ) : (
        <p className="note">
          No points: the daily puzzle is for practice. Your best gate count stays in your history.
        </p>
      )}
      {past.length > 0 && (
        <details className="daily-history">
          <summary>Your bests, last {past.length} days</summary>
          <ul>
            {past.map((d) => (
              <li key={d.date}>
                {d.date}: {d.bestGates} NAND
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
