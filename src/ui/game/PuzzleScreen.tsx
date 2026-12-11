/**
 * One puzzle, or one boss section: the brief, the workbench with its pins and parts, and the
 * result. Each test run is recorded as an attempt event; a pass offers "Pack as chip".
 * A boss without a section shows the boss screen (BossScreen.tsx).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { chipLibrary } from '../../core/chips.ts';
import { canPack, isOpen, puzzleProgress, unitKey } from '../../core/progress.ts';
import type { GradeReport, PublicPuzzle } from '../../engine/index.ts';
import { puzzleDoc, stripView, type ChipSpec, type Doc } from '../workbench/doc.ts';
import { carryDoc, netlistDoc } from '../workbench/startDoc.ts';
import { useWorkbench } from '../workbench/store.ts';
import type { GradeResult } from '../workbench/useSimulation.ts';
import { Workbench } from '../workbench/Workbench.tsx';
import { Balance } from './Balance.tsx';
import { BeforeYouStart } from './BeforeYouStart.tsx';
import { BossScreen } from './BossScreen.tsx';
import { HelpPanel } from './HelpPanel.tsx';
import { RichText } from './RichText.tsx';
import {
  CourseEnd,
  EarnedLine,
  hasStars,
  starRule,
  Stars,
  starTargets,
  useOpenedOnce,
} from './common.tsx';
import { useGame } from './store.ts';
import { circuitSlip, PassMoment } from './PassMoment.tsx';
import { ThemeSwitch } from '../theme/ThemeSwitch.tsx';
import { specOf, unitOf, unitSpec, type Unit } from './unit.ts';
import { Walkthrough } from './Walkthrough.tsx';
import { ProgramBench, programSpecOf } from '../program/ProgramBench.tsx';
import { WorksheetBench, worksheetOf } from '../program/WorksheetBench.tsx';

export { specOf } from './unit.ts';

/** How long the canvas must be still before its draft is saved (ms). */
const DRAFT_DELAY = 400;

/** A stored draft as a document, or null if it is missing or not JSON. */
function parseDraft(text: string | undefined): unknown {
  if (text === undefined) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** A saved layout as a document, whatever its pins. */
function restoreAny(layout: unknown): Doc | null {
  if (typeof layout !== 'object' || layout === null) return null;
  const d = layout as Partial<Doc>;
  return Array.isArray(d.nodes) && Array.isArray(d.edges) ? (structuredClone(d) as Doc) : null;
}

/** The saved layout of the last attempt, if it still has every puzzle pin. */
export function restoreLayout(layout: unknown, fresh: Doc): Doc | null {
  if (typeof layout !== 'object' || layout === null) return null;
  const d = layout as Partial<Doc>;
  if (!Array.isArray(d.nodes) || !Array.isArray(d.edges)) return null;
  const nodes = d.nodes;
  const hasPins = fresh.nodes.every((p) =>
    nodes.some(
      (n) => n.data.label === p.data.label && n.data.kind === p.data.kind && n.data.locked === true,
    ),
  );
  return hasPins ? (structuredClone(d) as Doc) : null;
}

export function ResultPanel({ unit, next }: { unit: Unit; next: PublicPuzzle | null }) {
  const progress = useGame((s) => s.progress);
  const record = useGame((s) => s.record);
  const open = useGame((s) => s.open);
  const { puzzle, section } = unit;
  const pp = puzzleProgress(progress, puzzle.id, section);
  if (!pp.passed) return null;
  const targets = starTargets(puzzle, section);
  const packable = section === undefined && canPack(puzzle, progress);
  const name = section === undefined ? puzzle.unlocks_part : undefined;
  // The author's reference result shows after a pass.
  const reference =
    section === undefined
      ? puzzle.reference_metrics
      : puzzle.sections?.find((s) => s.id === section)?.reference_metrics;
  return (
    <section className="result">
      <h2 className="stamp-head">Passed</h2>
      {targets ? (
        <>
          <p>
            Best: <Stars n={pp.bestStars} />
            {pp.bestGates !== null && pp.bestGates !== undefined && ` · ${pp.bestGates} NAND`}
          </p>
          <p className="note">{starRule(targets)}</p>
        </>
      ) : (
        pp.bestGates !== null &&
        pp.bestGates !== undefined && <p>Your circuit: {pp.bestGates} NAND</p>
      )}
      {reference && pp.bestGates !== null && (
        <p className="note">
          Reference circuit: {reference.gates} NAND, depth {reference.depth}.
          {pp.bestGates < reference.gates ? ' You beat it.' : ''}
        </p>
      )}
      <EarnedLine cause={pp.last?.status === 'pass' ? pp.last.seq : undefined} />
      {pp.assisted && (
        <p className="note">
          {targets ? 'Assisted: 1 star at most, no points.' : 'Assisted: no points.'}
        </p>
      )}
      {unit.why_it_works && (
        <p className="why">
          <RichText text={unit.why_it_works} />
        </p>
      )}
      {name && packable && (
        <button
          className="primary pack"
          onClick={() =>
            void record({
              type: 'chip_packed',
              puzzle: puzzle.id,
              name,
              netlist: pp.lastPass!.netlist!,
            })
          }
          title="Save your passed circuit as a chip in the parts bin"
        >
          Pack as chip {name}
        </button>
      )}
      {name && !packable && progress.chips[name] && (
        <p className="note">{name} is in your parts bin.</p>
      )}
      {section !== undefined ? (
        <button className="primary" onClick={() => open({ kind: 'puzzle', id: puzzle.id })}>
          Back to {puzzle.title}
        </button>
      ) : (
        <>
          {next && isOpen(next, progress) && (
            <button
              onClick={() => open({ kind: 'puzzle', id: next.id })}
              disabled={Boolean(name && !progress.chips[name])}
              title={
                name && !progress.chips[name]
                  ? `Pack ${name} first: later puzzles use it.`
                  : next.title
              }
            >
              Next: {next.title}
            </button>
          )}
          {!next && <CourseEnd />}
        </>
      )}
    </section>
  );
}

export function PuzzleScreen({ id, section }: { id: string; section?: string }) {
  const bundle = useGame((s) => s.bundle)!;
  const puzzle = bundle.puzzles.find((p) => p.id === id);
  if (!puzzle) return <p className="note">This puzzle is no longer in the game.</p>;
  // A boss section is read at the boss: its "Before you start" page shows on the boss screen.
  if (section !== undefined) return <PuzzleBody puzzle={puzzle} section={section} />;
  return (
    <BeforeYouStart puzzle={puzzle}>
      <PuzzleBody puzzle={puzzle} />
    </BeforeYouStart>
  );
}

function PuzzleBody({ puzzle, section }: { puzzle: PublicPuzzle; section?: string }) {
  if (puzzle.sections && section === undefined) return <BossScreen puzzle={puzzle} />;
  const unit = unitOf(puzzle, section);
  if (!unit) return <p className="note">Section "{section}" is not in this puzzle.</p>;
  const sheet = worksheetOf(unit);
  if (sheet) return <WorksheetBench unit={unit} sheet={sheet.sheet} mistakes={sheet.mistakes} />;
  const program = programSpecOf(unit);
  if (program) return <ProgramBench unit={unit} spec={program} />;
  return <UnitScreen unit={unit} />;
}

function UnitScreen({ unit }: { unit: Unit }) {
  const bundle = useGame((s) => s.bundle)!;
  const { puzzle, section } = unit;
  const spec = useMemo(() => unitSpec(unit), [unit]);
  useOpenedOnce(puzzle);

  // Set up the workbench once per unit. Later chip packs do not reset the canvas.
  useEffect(() => {
    if (!spec) return;
    const { progress } = useGame.getState();
    const fresh = puzzleDoc(spec.pins);
    const last = puzzleProgress(progress, puzzle.id, section).last;
    // The start canvas: a worked or faded start circuit, or a staged boss section's earlier
    // circuit (the player's last pass of that section).
    // A pass with no saved layout (an imported save) is laid out from its netlist.
    const startFrom = puzzle.sections?.find((s) => s.id === section)?.start_from;
    const earlierPass =
      startFrom !== undefined ? puzzleProgress(progress, puzzle.id, startFrom).lastPass : null;
    const earlierPins = specOf(puzzle.sections?.find((s) => s.id === startFrom) ?? {})?.pins;
    const earlier = earlierPass
      ? (restoreAny(earlierPass.layout) ??
        (earlierPins && earlierPass.netlist ? netlistDoc(earlierPass.netlist, earlierPins) : null))
      : null;
    const startNetlist =
      section === undefined && puzzle.start_circuit
        ? bundle.netlists[puzzle.start_circuit]
        : undefined;
    const start = earlier
      ? carryDoc(earlier, spec.pins)
      : startNetlist
        ? netlistDoc(startNetlist, spec.pins)
        : fresh;
    // The draft (the canvas as the player left it) comes first, then the last tested layout.
    const draft = parseDraft(useGame.getState().drafts[unitKey(puzzle.id, section)]);
    const chips: ChipSpec[] = Object.values(progress.chips)
      .filter((c) => spec.allowed_parts.includes(c.name))
      .map((c) => ({ name: c.name, inputs: c.inputs, outputs: c.outputs }));
    useWorkbench.getState().setup({
      doc: restoreLayout(draft, fresh) ?? restoreLayout(last?.layout, fresh) ?? start,
      spec,
      allowed: spec.allowed_parts,
      chips,
      library: chipLibrary(progress.chips),
      netlists: bundle.netlists,
      errorNames: Object.fromEntries(bundle.errors.map((e) => [e.id, e.name])),
    });
  }, [spec, puzzle, section, bundle]);

  // Draft autosave: store the canvas a short time after each change, and once
  // more when the unit closes. Declared after the setup, so the setup itself is not a change.
  useEffect(() => {
    if (!spec) return;
    const key = unitKey(puzzle.id, section);
    const save = () =>
      useGame.getState().saveDraft(key, JSON.stringify(stripView(useWorkbench.getState().doc)));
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
  }, [spec, puzzle.id, section]);

  const next = useMemo(() => {
    const i = bundle.puzzles.findIndex((p) => p.id === puzzle.id);
    return bundle.puzzles[i + 1] ?? null;
  }, [bundle, puzzle.id]);

  if (!spec) return <p className="note">This puzzle cannot open.</p>;
  return <UnitBody unit={unit} spec={spec} next={next} />;
}

function UnitBody({
  unit,
  spec,
  next,
}: {
  unit: Unit;
  spec: NonNullable<ReturnType<typeof unitSpec>>;
  next: PublicPuzzle | null;
}) {
  const bundle = useGame((s) => s.bundle)!;
  const open = useGame((s) => s.open);
  const record = useGame((s) => s.record);
  const assisted = useGame(
    (s) => puzzleProgress(s.progress, unit.puzzle.id, unit.section).assisted,
  );
  const { puzzle, section } = unit;
  // The pass moment shows after each run that passes.
  const report = useWorkbench((s) => s.report);
  const [closed, setClosed] = useState<GradeReport | null>(null);
  const moment = report?.status === 'pass' && closed !== report;
  const closeMoment = useCallback(() => setClosed(useWorkbench.getState().report), []);
  const where = { puzzle: puzzle.id, ...(section !== undefined ? { section } : {}) };

  const onGraded = (res: GradeResult, doc: Doc) => {
    if (!res.report) return;
    void record({
      type: 'attempt',
      ...where,
      content_version: bundle.content_version,
      status: res.report.status,
      stars: res.report.stars,
      gate_count: res.report.gateCount,
      depth: res.report.depth,
      netlist: res.netlist,
      layout: stripView(doc),
      ...(res.report.misconceptions.length > 0
        ? { errors: [...new Set(res.report.misconceptions.map((m) => m.error_type))] }
        : {}),
    });
  };
  const onRebuild = () => {
    if (!window.confirm('Clear the canvas and build the circuit again without help?')) return;
    void record({ type: 'rebuild_started', ...where });
    useWorkbench.getState().loadDoc(puzzleDoc(spec.pins));
  };

  return (
    <main className="puzzle">
      <header className="brief">
        {section !== undefined ? (
          <button onClick={() => open({ kind: 'puzzle', id: puzzle.id })} title="Back to the boss">
            ← {puzzle.title}
          </button>
        ) : (
          <button onClick={() => open({ kind: 'map' })} title="Back to the map">
            ← Map
          </button>
        )}
        <div className="brief-text">
          <h1>{unit.title}</h1>
          <p>
            <RichText text={unit.brief} />
          </p>
        </div>
        <Balance />
        <ThemeSwitch />
      </header>
      {moment && report && (
        <PassMoment
          stars={hasStars(puzzle, section) ? report.stars : 0}
          slip={circuitSlip(report)}
          title={
            section === undefined && puzzle.unlocks_part
              ? `the ${puzzle.unlocks_part} part`
              : unit.title
          }
          lockId={unit.lockId}
          assisted={assisted}
          onClose={closeMoment}
        />
      )}
      <Workbench
        key={unit.lockId}
        name={unit.lockId}
        onGraded={onGraded}
        panel={
          <>
            {section === undefined && puzzle.walkthrough && (
              <Walkthrough steps={puzzle.walkthrough} />
            )}
            <ResultPanel unit={unit} next={next} />
            <RunHistory unit={unit} />
          </>
        }
        help={<HelpPanel unit={unit} onRebuild={onRebuild} />}
      />
    </main>
  );
}

/**
 * The history of your runs: each tested circuit of this unit, oldest
 * first. Loading one puts it on the canvas, so you can step back through how you built it.
 */
function RunHistory({ unit }: { unit: Unit }) {
  const events = useGame((s) => s.events);
  const runs = events.filter(
    (e): e is Extract<typeof e, { type: 'attempt' }> =>
      e.type === 'attempt' &&
      e.puzzle === unit.puzzle.id &&
      e.section === unit.section &&
      e.layout !== undefined,
  );
  if (runs.length < 2) return null;
  return (
    <details className="run-history">
      <summary>Your runs ({runs.length})</summary>
      <ol>
        {runs.map((r, i) => (
          <li key={r.seq}>
            Run {i + 1}: {r.status}
            {r.gate_count !== null ? `, ${r.gate_count} NAND` : ''}{' '}
            <button
              className="link"
              onClick={() => {
                const d = restoreAny(r.layout);
                if (d) useWorkbench.getState().commit(d);
              }}
              title="Put this circuit on the canvas"
            >
              Load
            </button>
          </li>
        ))}
      </ol>
    </details>
  );
}
