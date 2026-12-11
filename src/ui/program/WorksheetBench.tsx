/**
 * The worksheet bench (trace puzzles): a fixed figure, fields to fill, and a check that marks each
 * field right or wrong. The check is the engine's gradeWorksheet; the answer key is hashed.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { puzzleProgress, unitKey } from '../../core/progress.ts';
import {
  gradeWorksheet,
  type PublicFieldMistake,
  type PublicWorksheet,
  type WorksheetReport,
} from '../../engine/index.ts';
import { Balance } from '../game/Balance.tsx';
import { hasStars, useOpenedOnce } from '../game/common.tsx';
import { HelpPanel } from '../game/HelpPanel.tsx';
import { LessonArticle } from '../game/LessonText.tsx';
import { SwitchLab } from './SwitchLab.tsx';
import { PassMoment } from '../game/PassMoment.tsx';
import { ResultPanel } from '../game/PuzzleScreen.tsx';
import { RichText } from '../game/RichText.tsx';
import { useGame } from '../game/store.ts';
import type { Unit } from '../game/unit.ts';
import { ThemeSwitch } from '../theme/ThemeSwitch.tsx';
import './program.css';

type Mistake = { match: { field_equals?: PublicFieldMistake }; hint: string; error_type: string };

/** The worksheet of a unit and its mistakes, or null if the unit is not a worksheet. */
export function worksheetOf(unit: Unit): { sheet: PublicWorksheet; mistakes: Mistake[] } | null {
  const src =
    unit.section === undefined
      ? unit.puzzle
      : unit.puzzle.sections?.find((s) => s.id === unit.section);
  if (!src?.worksheet) return null;
  const mistakes = (src.misconceptions ?? []).filter((m) => m.match.field_equals) as Mistake[];
  return { sheet: src.worksheet, mistakes };
}

const parseDraft = (text: string | undefined): Record<string, string> | null => {
  if (text === undefined) return null;
  try {
    const v = JSON.parse(text) as unknown;
    return typeof v === 'object' && v !== null ? (v as Record<string, string>) : null;
  } catch {
    return null;
  }
};

export function WorksheetBench({
  unit,
  sheet,
  mistakes,
}: {
  unit: Unit;
  sheet: PublicWorksheet;
  mistakes: Mistake[];
}) {
  const bundle = useGame((s) => s.bundle)!;
  const open = useGame((s) => s.open);
  const record = useGame((s) => s.record);
  const { puzzle, section } = unit;
  useOpenedOnce(puzzle);
  const key = unitKey(puzzle.id, section);
  const assisted = useGame((s) => puzzleProgress(s.progress, puzzle.id, section).assisted);
  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    const st = useGame.getState();
    const last = puzzleProgress(st.progress, puzzle.id, section).last;
    return parseDraft(st.drafts[key]) ?? last?.answers ?? {};
  });
  const [report, setReport] = useState<WorksheetReport | null>(null);
  const [checked, setChecked] = useState<Record<string, string> | null>(null);
  const [closed, setClosed] = useState<WorksheetReport | null>(null);
  const where = { puzzle: puzzle.id, ...(section !== undefined ? { section } : {}) };

  useEffect(() => {
    const t = setTimeout(() => useGame.getState().saveDraft(key, JSON.stringify(answers)), 400);
    return () => clearTimeout(t);
  }, [key, answers]);

  const check = useCallback(() => {
    const r = gradeWorksheet(sheet, answers, bundle.solution_salt, unit.lockId, mistakes);
    setReport(r);
    setChecked(answers);
    void record({
      type: 'attempt',
      ...where,
      content_version: bundle.content_version,
      status: r.status,
      stars: r.stars,
      gate_count: null,
      depth: null,
      answers,
      ...(r.misconceptions.length > 0
        ? { errors: [...new Set(r.misconceptions.map((m) => m.error_type))] }
        : {}),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, answers, bundle, unit.lockId, mistakes, record]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        check();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [check]);

  const next = useMemo(() => {
    const i = bundle.puzzles.findIndex((p) => p.id === puzzle.id);
    return bundle.puzzles[i + 1] ?? null;
  }, [bundle, puzzle.id]);
  const errorNames = Object.fromEntries(bundle.errors.map((e) => [e.id, e.name]));
  // A lesson check passes quietly (the result card ticks it); a trace worksheet gets a short
  // "Checked." moment. "It works." is kept for things that run (game designer review #7).
  const moment = report?.status === 'pass' && closed !== report && unit.puzzle.type !== 'lesson';
  // A mark shows only while the field still holds the value that was checked.
  const mark = (id: string) => {
    if (!report || !checked || checked[id] !== answers[id]) return null;
    return report.results.find((r) => r.id === id)?.correct ? 'ok' : 'fail';
  };
  // Warm-up fields (learning review #14) show above the lesson; on other pages they stay in order.
  const warmups =
    section === undefined && puzzle.lesson ? sheet.fields.filter((f) => f.warmup) : [];
  const mainFields = sheet.fields.filter((f) => !warmups.includes(f));
  const field = (f: (typeof sheet.fields)[number]) => {
    const m = mark(f.id);
    return (
      <label key={f.id} className={`field ${m ?? ''}`}>
        <span>
          <RichText text={f.label} />
          {f.kind === 'number' && f.base === 16 ? ' (hex)' : ''}
        </span>
        <input
          className="val"
          aria-label={`${f.label}${f.kind === 'number' && f.base === 16 ? ' (hex)' : ''}`}
          value={answers[f.id] ?? ''}
          onChange={(e) => setAnswers({ ...answers, [f.id]: e.target.value })}
          aria-invalid={m === 'fail'}
          autoComplete="off"
          spellCheck={false}
        />
        {m && (
          <b className={m} aria-hidden="true">
            {m === 'ok' ? '✓' : '✗'}
          </b>
        )}
      </label>
    );
  };
  const onRebuild = () => {
    if (!window.confirm('Clear the answers and fill the worksheet again without help?')) return;
    void record({ type: 'rebuild_started', ...where });
    setAnswers({});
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
      <div className="worksheet-bench">
        <section className="program-editor worksheet" aria-label="Worksheet">
          {section === undefined && puzzle.lesson && (
            <>
              {warmups.length > 0 && (
                <section className="warmup" aria-labelledby="warmup-title">
                  <h2 id="warmup-title">Warm-up: from the levels before</h2>
                  <p className="note">
                    Answer from memory before you read. They are checked with the questions at the
                    end.
                  </p>
                  <div className="fields">{warmups.map(field)}</div>
                </section>
              )}
              <LessonArticle title={puzzle.title} lesson={puzzle.lesson} />
              <h2 className="self-check">Check what you learned</h2>
            </>
          )}
          {sheet.diagram && (
            <figure
              className="diagram"
              role="img"
              aria-label={sheet.diagram.alt}
              // The SVG comes from content/diagrams, checked at build time (no script, links or styles).
              dangerouslySetInnerHTML={{ __html: sheet.diagram.svg }}
            />
          )}
          {sheet.figure && sheet.lab !== 'switches' && <pre className="figure">{sheet.figure}</pre>}
          {sheet.lab === 'switches' && (
            <SwitchLab
              onTry={(a, b) =>
                setAnswers((prev) => ({
                  ...prev,
                  [`s${a}${b}`]: String(a & b),
                  [`p${a}${b}`]: String(a | b),
                }))
              }
            />
          )}
          <form
            className="fields"
            onSubmit={(e) => {
              e.preventDefault();
              check();
            }}
          >
            {mainFields.map(field)}
            <button type="submit" hidden />
          </form>
          {moment && report && (
            <PassMoment
              stars={hasStars(unit.puzzle, unit.section) ? report.stars : 0}
              slip={{
                rows: sheet.fields.map((f) => `${f.id}: ${answers[f.id] ?? ''}`),
                foot: `${sheet.fields.length} fields`,
              }}
              title={unit.title}
              lockId={unit.lockId}
              assisted={assisted}
              heading="Checked."
              verb="You worked out"
              onClose={() => setClosed(report)}
            />
          )}
        </section>
        <aside className="status">
          <button className="primary run-tests" onClick={check} title="Check (Ctrl+Enter)">
            Check <kbd aria-hidden="true">Ctrl+Enter</kbd>
          </button>
          {report && (
            <section className="report" aria-label="Check report">
              <h2>Check</h2>
              <p className={report.status === 'pass' ? 'ok' : 'bad'}>
                {report.results.filter((r) => r.correct).length} of {report.results.length} fields
                right.
              </p>
              {report.misconceptions.map((m) => (
                <p key={m.error_type} className="message">
                  <b>Known mistake: {errorNames[m.error_type] ?? m.error_type}.</b> {m.hint}
                </p>
              ))}
            </section>
          )}
          <ResultPanel unit={unit} next={next} />
          <HelpPanel unit={unit} onRebuild={onRebuild} />
        </aside>
      </div>
    </main>
  );
}
