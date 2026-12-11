/** Right-hand panel: gate count, depth, problems, the sandbox test run and the shortcut list. */
import { TextMode } from './TextMode.tsx';
import { useEffect, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LINT_CODES, type VectorResult } from '../../engine/index.ts';
import { shareCode } from './clip.ts';
import { formatRow, formatValue, NUMBER_FORMATS } from './format.ts';
import { LINT_TEXT, lintParts } from './lint.ts';
import { GoalTable } from './GoalTable.tsx';
import { TimePanel } from './TimePanel.tsx';
import { useWorkbench } from './store.ts';

export const SHORTCUTS: [string, string][] = [
  ['I / O / N', 'Place input, output, NAND at the pointer'],
  ['0 / 1', 'Place constant 0 or 1'],
  ['S / M', 'Place split or merge'],
  ['Shift+click', 'Select several parts'],
  ['W', 'Wire the 2 selected parts'],
  ['Shift+W', 'Wire all free pins of the 2 selected parts, in order'],
  ['Shift+R', 'Repeat the selected part for all bits of its split and merge'],
  ['Ctrl+C / Ctrl+V', 'Copy / paste the selected parts'],
  ['Ctrl+D', 'Duplicate the selected parts'],
  ['Del / Backspace', 'Delete selection'],
  ['Ctrl+Z / Ctrl+Y', 'Undo / redo'],
  ['T', 'Run tests'],
  ['B / R', 'Step back / power up again (circuits with state)'],
  ['K', 'Tick the clock CLK: one rising and one falling edge'],
  ['F', 'Fit the circuit in view'],
  ['] / [', 'Select the next / previous part (Shift+]: add it to the selection)'],
  ['Esc', 'Clear the selection'],
  ['Space / Enter', 'Toggle the selected input, or type its value (canvas focused)'],
  ['F2', 'Rename the selected input or output'],
  ['Arrow keys', 'Move the selected parts (Shift: 5 steps)'],
  [
    'Alt+Shift+E',
    'Edit the circuit as text: also the way to delete one wire or wire a chosen pin by keyboard',
  ],
  ['Tab', 'Leave the canvas'],
  ['Drag a pin', 'Draw a wire (or tap a pin, then tap another pin)'],
];

/**
 * One always-present live region (WCAG 4.1.3): the test result is written into it, so a screen
 * reader announces it where focus is. Editor messages have their own always-present region.
 */
function Announcer() {
  const report = useWorkbench((s) => s.report);
  const error = useWorkbench((s) => s.reportError);
  // A run number makes each run's text new, so a second run with the same result is announced
  // too (accessibility review N6).
  // Counted while rendering, from the previous result (React: "storing information from
  // previous renders"), not in an effect.
  const [seen, setSeen] = useState({ report, error, run: 0 });
  if (seen.report !== report || seen.error !== error)
    setSeen({ report, error, run: seen.run + (report || error ? 1 : 0) });
  const run = seen.run;
  const parts: string[] = [];
  if (report || error) parts.push(`Run ${run}:`);
  if (error) parts.push(error);
  else if (report?.status === 'invalid') parts.push('Cannot test the circuit.');
  else if (report?.tests) {
    const t = report.tests;
    parts.push(
      report.status === 'pass'
        ? `Result: every test passes, ${t.total} of ${t.total}.`
        : `Result: ${t.total - t.failed} of ${t.total} rows pass, ${t.failed} fail.`,
    );
  }
  return (
    <p className="sr-only" role="status" aria-live="polite">
      {parts.join(' ')}
    </p>
  );
}

/**
 * Show the frame meter only in the dev build or with ?fps in the address. Testers read a low
 * idle value (the browser slows animation frames when nothing moves) as a fault.
 */
const SHOW_FPS =
  import.meta.env.DEV ||
  (typeof location !== 'undefined' && new URLSearchParams(location.search).has('fps'));

/** Frames per second of the page, for the performance check. */
function FpsMeter() {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let frames = 0;
    let raf = 0;
    const tick = () => {
      frames++;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const timer = setInterval(() => {
      setFps(frames);
      (window as unknown as { __fps?: number }).__fps = frames;
      frames = 0;
    }, 1000);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
    };
  }, []);
  return <span className="fps">{fps} fps</span>;
}

/** Most test rows that the report lists one by one. */
const MAX_ROWS = 16;

/**
 * The visible test rows, played one by one (0.08 s apart) with a tick or a cross. The play
 * stops at the first wrong row; a button shows the rest.
 */
/** Pin widths by pin name: from the puzzle pins, or from the IN and OUT parts. */
function usePinWidths(): Record<string, number> {
  return useWorkbench(
    useShallow((s) =>
      Object.fromEntries(
        s.spec
          ? [...s.spec.pins.inputs, ...s.spec.pins.outputs].map((p) => [p.name, p.width])
          : s.doc.nodes
              .filter((n) => n.data.kind === 'IN' || n.data.kind === 'OUT')
              .map((n) => [n.data.label ?? n.id, n.data.width]),
      ),
    ),
  );
}

/** The number format toggle (backlog item 19). Shown only when the circuit has a bus pin. */
function NumberFormatSwitch() {
  const format = useWorkbench((s) => s.numberFormat);
  const setFormat = useWorkbench((s) => s.setNumberFormat);
  const widths = usePinWidths();
  if (!Object.values(widths).some((w) => w > 1)) return null;
  return (
    <div className="number-format" role="radiogroup" aria-label="Number format">
      <span>Numbers</span>
      {NUMBER_FORMATS.map((f) => (
        <button
          key={f.id}
          role="radio"
          aria-checked={format === f.id}
          className={format === f.id ? 'on' : ''}
          title={f.title}
          onClick={() => setFormat(f.id)}
        >
          {f.label}
        </button>
      ))}
    </div>
  );
}

function RowList({ results, limit }: { results: VectorResult[]; limit: number }) {
  const format = useWorkbench((s) => s.numberFormat);
  const widths = usePinWidths();
  // The results array is new for each run, so "show all" resets on the next run.
  const [allFor, setAllFor] = useState<VectorResult[] | null>(null);
  const visible = results.slice(0, limit);
  const stop = visible.findIndex((r) => !r.passed);
  const shown = stop === -1 || allFor === results ? visible : visible.slice(0, stop + 1);
  if (visible.length === 0) return null;
  const line = (v: Record<string, number>) => formatRow(v, widths, format, ' ');
  return (
    <>
      <ol className="rows" aria-label="Test rows">
        {shown.map((r, i) => (
          <li
            key={r.index}
            className={r.passed ? 'pass' : 'fail'}
            style={{ animationDelay: `${i * 80}ms` }}
          >
            <span>
              {line(r.inputs)} → {line(r.actual)}
            </span>
            <span className="tick" aria-label={r.passed ? 'pass' : 'fail'}>
              {r.passed ? 'OK' : '✕'}
            </span>
          </li>
        ))}
      </ol>
      {shown.length < visible.length && (
        <button className="link show-rows" onClick={() => setAllFor(results)}>
          Show all {visible.length} rows
        </button>
      )}
    </>
  );
}

/** After a pass: the length of the slowest path against the 3-star depth target. */
function SlowestPath() {
  const critical = useWorkbench((s) => (s.critical?.report === s.report ? s.critical : null));
  const target = useWorkbench((s) => s.spec?.stars?.depth?.[2]);
  const show = useWorkbench((s) => s.showCritical);
  const setShow = useWorkbench((s) => s.setShowCritical);
  if (!critical || critical.path.depth === 0) return null;
  const d = critical.path.depth;
  return (
    <div className="slowest">
      <span>
        Slowest path: {d} NAND
        {target !== undefined &&
          (d <= target ? ` (3-star target: ${target}, met)` : ` (3-star target: ${target})`)}
      </span>
      <button className="link" aria-pressed={show} onClick={() => setShow(!show)}>
        {show ? 'Hide path' : 'Show path'}
      </button>
    </div>
  );
}

function Report() {
  const report = useWorkbench((s) => s.report);
  const error = useWorkbench((s) => s.reportError);
  const errorNames = useWorkbench((s) => s.errorNames);
  const format = useWorkbench((s) => s.numberFormat);
  const widths = usePinWidths();
  const clocked = useWorkbench((s) => s.spec?.tests.mode === 'clocked');
  if (error) return <p className="report bad">{error}</p>;
  if (!report) return null;
  if (report.status === 'invalid') {
    return (
      <div className="report bad">
        <strong>Cannot test the circuit.</strong>
        <ul>
          {report.issues.map((i) => (
            <li key={i.code}>{i.message}</li>
          ))}
          {report.netlistErrors.map((e, k) => (
            <li key={k}>{e.message}</li>
          ))}
        </ul>
      </div>
    );
  }
  const t = report.tests!;
  const first = t.firstFailure === null ? null : t.results[t.firstFailure]!;
  const firstHidden = t.firstFailure !== null && t.firstFailure >= report.hiddenFrom;
  const fmt = (v: Record<string, number>) => formatRow(v, widths, format);
  return (
    <div className={`report ${report.status === 'pass' ? 'good' : 'bad'}`}>
      <strong>{report.status === 'pass' ? 'All tests pass.' : 'Almost. Some tests fail.'}</strong>
      <div>
        {t.total - t.failed} of {t.total} rows pass
      </div>
      <RowList results={t.results} limit={Math.min(report.hiddenFrom, MAX_ROWS)} />
      {Math.min(report.hiddenFrom, t.results.length) > MAX_ROWS && (
        <div className="bin-note">The list shows the first {MAX_ROWS} rows.</div>
      )}
      {first && firstHidden && (
        <div className="first-fail">A hidden test fails. Check the edge cases of your circuit.</div>
      )}
      {first && !firstHidden && (
        <div className="first-fail">
          First wrong {clocked ? `step (t = ${t.firstFailure})` : 'row'}: {fmt(first.inputs)}
          <br />
          Expected {fmt(first.expected)}, got {fmt(first.actual)}
          {first.unstable && (
            <>
              <br />
              The circuit does not settle at this step: it oscillates.
            </>
          )}
        </div>
      )}
      {report.misconceptions.map((m) => (
        <div key={m.error_type} className="misconception">
          {errorNames[m.error_type] && (
            <strong className="mistake-name">Known mistake: {errorNames[m.error_type]}</strong>
          )}
          <p>{m.hint}</p>
        </div>
      ))}
      {report.status === 'pass' && (
        <div>
          Gates {report.gateCount} · depth {report.depth} · {'★'.repeat(report.stars)}
          {'☆'.repeat(3 - report.stars)}
        </div>
      )}
      <SlowestPath />
    </div>
  );
}

/**
 * Lint checks: each issue with a short hint. A click selects its parts, so the
 * canvas rings them. Open by itself when there is a loop or two drivers.
 */
function LintList() {
  const lint = useWorkbench((s) => s.live?.lint);
  const setSelection = useWorkbench((s) => s.setSelection);
  if (!lint || lint.length === 0) return null;
  const harmful = lint.some(
    (i) => i.code === 'combinational-loop' || i.code === 'multiple-drivers',
  );
  return (
    <details className="lint" open={harmful}>
      <summary>
        Checks: {lint.length} {lint.length === 1 ? 'thing' : 'things'} to look at
      </summary>
      <ul>
        {lint.map((issue) => (
          <li key={issue.code} className={`lint-item lint-${issue.code}`}>
            <button
              className="link"
              title="Select these parts"
              onClick={() => setSelection(lintParts(useWorkbench.getState().doc, issue), [])}
            >
              {LINT_TEXT[issue.code].title} · {issue.refs.length}{' '}
              {issue.refs.length === 1 ? 'part' : 'parts'}
            </button>
            <p>{LINT_TEXT[issue.code].hint}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * Share codes: copy the circuit as a text code, or load a code. Nothing leaves
 * the device; the player moves the text.
 */
function ShareBox() {
  const loadCode = useWorkbench((s) => s.loadCode);
  const [code, setCode] = useState('');
  const [text, setText] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const copy = () => {
    const c = shareCode(useWorkbench.getState().doc);
    setCode(c);
    void navigator.clipboard?.writeText(c).then(
      () => setNote('The code is on your clipboard.'),
      () => setNote('Select the code and copy it.'),
    );
  };
  const load = () => {
    const problem = loadCode(text);
    setNote(problem ?? 'Circuit loaded. Press Ctrl+Z to undo.');
    if (!problem) setText('');
  };
  return (
    <details className="share-box">
      <summary>Circuit code</summary>
      <button onClick={copy}>Copy circuit code</button>
      {code && (
        <textarea
          className="code-out"
          aria-label="Circuit code"
          readOnly
          value={code}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
      <label className="code-in">
        Paste a code
        <textarea
          value={text}
          placeholder="CPU1-…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
        />
      </label>
      <button onClick={load} disabled={!text.trim()}>
        Load code
      </button>
      {note && (
        <p className="note" role="status">
          {note}
        </p>
      )}
    </details>
  );
}

export function StatusPanel({
  onRunTests,
  panel,
  help,
}: {
  onRunTests: () => void;
  panel?: ReactNode;
  help?: ReactNode;
}) {
  const puzzle = useWorkbench((s) => s.spec !== null);
  const live = useWorkbench((s) => s.live);
  const canUndo = useWorkbench((s) => s.past.length > 0);
  const canRedo = useWorkbench((s) => s.future.length > 0);
  const undo = useWorkbench((s) => s.undo);
  const redo = useWorkbench((s) => s.redo);
  const expected = useWorkbench((s) => s.expected);
  const setExpected = useWorkbench((s) => s.setExpected);
  const message = useWorkbench((s) => s.message);
  // useShallow: a drag replaces the nodes array but not the output nodes, so no re-render.
  // Lint codes (a loop, two drivers) show in the checks list, with a hint.
  const errors =
    live && !live.ok
      ? live.errors.filter((e) => !(LINT_CODES as readonly string[]).includes(e.code))
      : [];
  const outputs = useWorkbench(useShallow((s) => s.doc.nodes.filter((n) => n.data.kind === 'OUT')));
  const format = useWorkbench((s) => s.numberFormat);
  // Order: the goal, then the action and its result, then help,
  // then details. Related things sit together, so the main loop needs little pointer travel.
  return (
    <aside className="status">
      <Announcer />
      <div className="row">
        <button onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">
          Undo
        </button>
        <button onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)">
          Redo
        </button>
        {SHOW_FPS && <FpsMeter />}
      </div>
      {panel}
      <GoalTable />
      <TimePanel />
      <section className="test-block" aria-label="Test">
        {!puzzle && (
          <label className="expected">
            Expected outputs
            <input
              value={expected}
              placeholder="OUT = A NOR B"
              onChange={(e) => setExpected(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') onRunTests();
              }}
            />
          </label>
        )}
        <button className="run-tests" onClick={onRunTests} title="Run tests (T)">
          Run tests <kbd aria-hidden="true">T</kbd>
        </button>
        <Report />
      </section>
      <TextMode />
      {help}
      {outputs.length > 0 && live?.ok && (
        <dl className="metrics">
          {outputs.map((o) => (
            <div key={o.id} className="metric-pair">
              <dt>{o.data.label}</dt>
              <dd>{formatValue(live.values[o.data.label ?? o.id], o.data.width, format)}</dd>
            </div>
          ))}
        </dl>
      )}
      {errors.length > 0 && (
        <ul className="problems bad">
          {errors.map((e, k) => (
            <li key={k}>{e.message}</li>
          ))}
        </ul>
      )}
      <LintList />
      <p className="message" role="status">
        {message}
      </p>
      {/* Tools for later: one disclosure keeps the panel short (accessibility review #15). */}
      <details className="more-box">
        <summary>More: circuit size, number format, circuit code, keys</summary>
        <dl className="metrics">
          <dt>Gates</dt>
          <dd>{live?.gateCount ?? '–'} NAND</dd>
          <dt>Depth</dt>
          <dd>{live?.depth ?? '–'} NAND</dd>
        </dl>
        <NumberFormatSwitch />
        <ShareBox />
        <details className="keys-box">
          <summary>Keys</summary>
          <dl className="keys">
            {SHORTCUTS.map(([k, v]) => (
              <div key={k} className="key-row">
                <dt>
                  <kbd>{k}</kbd>
                </dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </details>
      </details>
    </aside>
  );
}
