/**
 * The program bench (World 6): write a program for the course CPU, step through it on the
 * machine, and run the tests. The machine in the view is the same Computer the grader uses
 * (src/engine/system.ts); the grade runs in the worker.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { unitKey, puzzleProgress } from '../../core/progress.ts';
import { chipNetlist } from '../../core/chips.ts';
import { cpuOwnership } from '../../core/ownership.ts';
import {
  compile,
  compileCpu,
  Computer,
  evaluate,
  disassembleAt,
  formatOfText,
  hex2,
  readProgram,
  type CacheView,
  type MachineView,
  type ProgramReport,
  type ProgramSpec,
} from '../../engine/index.ts';
import { Balance } from '../game/Balance.tsx';
import { HelpPanel } from '../game/HelpPanel.tsx';
import { PassMoment } from '../game/PassMoment.tsx';
import { ResultPanel } from '../game/PuzzleScreen.tsx';
import { RichText } from '../game/RichText.tsx';
import { useGame } from '../game/store.ts';
import { hasStars, useOpenedOnce } from '../game/common.tsx';
import type { Unit } from '../game/unit.ts';
import { ThemeSwitch } from '../theme/ThemeSwitch.tsx';
import { motionReduced, useSettings } from '../theme/settings.ts';
import { gradeProgramInWorker } from '../workbench/useSimulation.ts';
import './program.css';

/** Instructions a second for Run; 0 = as fast as the machine goes. */
const SPEEDS = [2, 10, 100, 0];
const DRAFT_DELAY = 400;
/** What each MAC port does, for the machine panel. */
const MAC_PORT_NAMES: Record<number, string> = {
  0xf4: 'F4 (set A)',
  0xf5: 'F5 (set B, ACC += A × B)',
  0xf6: 'F6 (read ACC)',
  0xf7: 'F7 (clear ACC)',
};

/** The program spec of a unit: the section's for a boss section, else the puzzle's. */
export function programSpecOf(unit: Unit): ProgramSpec | null {
  const src =
    unit.section === undefined
      ? unit.puzzle
      : unit.puzzle.sections?.find((s) => s.id === unit.section);
  if (!src?.program_tests) return null;
  const spec: ProgramSpec = { program_tests: src.program_tests };
  if (src.stars) spec.stars = src.stars;
  if (src.misconceptions) spec.misconceptions = src.misconceptions;
  return spec;
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName);

function Listing({
  source,
  format,
  breaks,
  onToggle,
  pc,
}: {
  source: string;
  format: 'hex' | 'asm';
  /** Breakpoints: Run stops before the instruction at each of these addresses. */
  breaks: ReadonlySet<number>;
  onToggle: (at: number) => void;
  pc: number | null;
}) {
  const r = useMemo(() => readProgram(source, format), [source, format]);
  if (!r.ok)
    return (
      <ul className="asm-errors" aria-label="Program errors">
        {r.errors.slice(0, 8).map((e, i) => (
          <li key={i} className="bad">
            Line {e.line}: {e.message}
          </li>
        ))}
      </ul>
    );
  // Walk the program from each start of a run of used bytes, one instruction at a time.
  const { image } = r.program;
  const used = new Set(r.program.used);
  const rows: { at: number; bytes: string; text: string }[] = [];
  for (let at = 0; at < image.length;) {
    if (!used.has(at)) {
      at++;
      continue;
    }
    const d = disassembleAt(image, at);
    const size = used.has(at + 1) ? d.size : 1;
    rows.push({
      at,
      bytes: Array.from({ length: size }, (_, k) => hex2(image[at + k] ?? 0)).join(' '),
      text: size === d.size ? d.text : `.byte 0x${hex2(image[at]!)}`,
    });
    at += size;
  }
  return (
    <table className="listing" aria-label="Program listing">
      <tbody>
        {rows.map((x) => (
          <tr
            key={x.at}
            className={`${breaks.has(x.at) ? 'break' : ''} ${pc === x.at ? 'at-pc' : ''}`}
          >
            <td>
              <button
                className="bp"
                aria-pressed={breaks.has(x.at)}
                title={`Breakpoint at ${hex2(x.at)}: Run stops here`}
                onClick={() => onToggle(x.at)}
              >
                {breaks.has(x.at) ? '●' : '○'}
              </button>
            </td>
            <td className="val">{hex2(x.at)}</td>
            <td className="val">{x.bytes}</td>
            <td className="val">{x.text}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "Running on your CPU": how many CPU parts are chips the player built (src/core/ownership.ts). */
function YourCpu({ cpuPath }: { cpuPath: string }) {
  const bundle = useGame((s) => s.bundle)!;
  const chips = useGame((s) => s.progress.chips);
  const own = useMemo(() => {
    const cpu = bundle.netlists[cpuPath];
    return cpu ? cpuOwnership(cpu, chips) : null;
  }, [bundle, cpuPath, chips]);
  if (!own || own.total === 0) return null;
  return (
    <p className="note your-cpu">
      Running on your CPU: {own.yours} of {own.total} parts are chips you built
      {own.names.length > 0 ? ` (${own.names.join(', ')})` : ''}.
    </p>
  );
}

/** A 7-segment digit: bit 0 is segment a, bit 6 is g (the order of your SEG7 chip). */
function SevenSeg({ seg, label }: { seg: number; label: string }) {
  const on = (i: number) => ((seg >> i) & 1 ? 'seg on' : 'seg');
  return (
    <svg viewBox="0 0 34 56" width="34" height="56" role="img" aria-label={label}>
      <rect className={on(0)} x="7" y="2" width="20" height="5" rx="2" />
      <rect className={on(1)} x="27" y="7" width="5" height="19" rx="2" />
      <rect className={on(2)} x="27" y="30" width="5" height="19" rx="2" />
      <rect className={on(3)} x="7" y="49" width="20" height="5" rx="2" />
      <rect className={on(4)} x="2" y="30" width="5" height="19" rx="2" />
      <rect className={on(5)} x="2" y="7" width="5" height="19" rx="2" />
      <rect className={on(6)} x="7" y="25.5" width="20" height="5" rx="2" />
    </svg>
  );
}

/** The display port drawn by the player's own SEG7 chip, one digit per nibble (review #18). */
function DisplayDigits({ value }: { value: number }) {
  const seg7 = useGame((s) => s.progress.chips.SEG7);
  const circuit = useMemo(() => {
    if (!seg7) return null;
    const r = compile(chipNetlist(seg7));
    return r.ok ? r.circuit : null;
  }, [seg7]);
  if (!circuit) return null;
  const digit = (d: number) => evaluate(circuit, { D: d }).SEG ?? 0;
  return (
    <span className="seven-seg" title="Drawn by your SEG7 chip">
      <SevenSeg seg={digit(value >> 4)} label={`Digit ${(value >> 4).toString(16)}`} />
      <SevenSeg seg={digit(value & 15)} label={`Digit ${(value & 15).toString(16)}`} />
      <span className="note">drawn by your SEG7 chip</span>
    </span>
  );
}

/** The data cache as the program runs (game designer review #5): lines, tags, hits, misses. */
function CachePanel({ cache, running }: { cache: CacheView; running: boolean }) {
  const { lines, block } = cache.config;
  const last = cache.last;
  return (
    <section className="cache-panel" aria-label="Data cache">
      <h2>Data cache</h2>
      <p className="note">
        {lines} lines of {block} bytes, direct-mapped. Hits {cache.hits} · misses {cache.misses}
      </p>
      {cache.config.penalty ? (
        <p className="note">
          Each miss waits {cache.config.penalty} cycles for RAM:{' '}
          {cache.misses * cache.config.penalty} cycles of waiting so far, counted in the tests.
        </p>
      ) : null}
      <table className="truth-table cache-lines">
        <thead>
          <tr>
            <th scope="col">Line</th>
            <th scope="col">Holds bytes</th>
          </tr>
        </thead>
        <tbody>
          {cache.tags.map((tag, i) => {
            const from = tag === null ? null : (tag * lines + i) * block;
            const now = last?.line === i;
            return (
              <tr key={i} className={now ? (last!.hit ? 'hit' : 'miss') : undefined}>
                <td>{i}</td>
                <td className="val">
                  {from === null ? 'empty' : `${hex2(from)}–${hex2(from + block - 1)}`}
                  {now ? (last!.hit ? ' · hit' : ' · miss') : ''}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {/* Quiet while the program runs: one line per access would flood a screen reader (N1). */}
      <p className="note" aria-live={running ? 'off' : 'polite'}>
        {last
          ? `Last access: ${last.write ? 'write' : 'read'} ${hex2(last.addr)}, line ${last.line}, ${last.hit ? 'hit' : 'miss'}.`
          : 'No data access yet.'}
      </p>
    </section>
  );
}

function MachinePanel({
  view,
  prev,
  usesIo,
  usesMac,
  cpuPath,
  running,
  onSwitch,
}: {
  view: MachineView;
  prev: MachineView | null;
  usesIo: boolean;
  /** The puzzle uses the MAC unit: show A and ACC from the start. */
  usesMac: boolean;
  cpuPath: string;
  /** The program runs on its own: live text stays quiet. */
  running: boolean;
  /** Flip one switch (bit 0–7). */
  onSwitch: (bit: number) => void;
}) {
  const changed = (i: number) => prev !== null && prev.memory[i] !== view.memory[i];
  const reg = (name: string, v: number, was?: number) => (
    <div className={`reg${was !== undefined && was !== v ? ' changed' : ''}`} key={name}>
      <span>{name}</span>
      <b className="val">{hex2(v)}</b>
    </div>
  );
  return (
    <section className="machine" aria-label="Machine">
      <YourCpu cpuPath={cpuPath} />
      <h2>Registers</h2>
      <div className="regs">
        {view.regs.map((v, i) => reg(`R${i}`, v, prev?.regs[i]))}
        {reg('PC', view.pc, prev?.pc)}
        {reg('SP', view.sp, prev?.sp)}
        {reg('IR', view.ir, prev?.ir)}
      </div>
      <p className="flags">
        Flags:{' '}
        {(['Z', 'N', 'C', 'V'] as const).map((f) => (
          <span key={f} className={view.flags[f] ? 'on' : ''}>
            {f} {view.flags[f]}
          </span>
        ))}
      </p>
      <p className="note">
        Cycle {view.cycle}
        {view.halted ? ' · halted' : ''}
        {' · next: '}
        <span className="val">{disassembleAt(view.memory, view.pc).text}</span>
      </p>
      {view.fault && <p className="bad">{view.fault}</p>}
      {(usesMac || view.mac !== 0 || view.macA !== 0) && (
        <p className="note">
          MAC unit (F4–F7): A <b className="val">{hex2(view.macA)}</b> · ACC{' '}
          <b className="val">{hex2(view.mac)}</b>
          {view.macPort !== null && ` · last access: ${MAC_PORT_NAMES[view.macPort] ?? ''}`}
        </p>
      )}
      {view.cache && <CachePanel cache={view.cache} running={running} />}
      {usesIo && (
        <>
          <h2>I/O</h2>
          <div className="switches" role="group" aria-label={`Switches ${hex2(view.switches)}`}>
            {[7, 6, 5, 4, 3, 2, 1, 0].map((b) => (
              <button
                key={b}
                className={(view.switches >> b) & 1 ? 'on' : ''}
                aria-pressed={((view.switches >> b) & 1) === 1}
                title={`Switch ${b}`}
                onClick={() => onSwitch(b)}
              >
                {(view.switches >> b) & 1}
              </button>
            ))}
          </div>
          <div className="leds" aria-label={`LEDs ${hex2(view.leds)}`}>
            {[7, 6, 5, 4, 3, 2, 1, 0].map((b) => (
              <span key={b} className={(view.leds >> b) & 1 ? 'lit' : ''} />
            ))}
          </div>
          <p>
            Display:{' '}
            <b className="val display" aria-label="Display">
              {view.display === null ? '--' : hex2(view.display)}
            </b>{' '}
            {view.display !== null && <DisplayDigits value={view.display} />}
          </p>
        </>
      )}
      <h2>Memory</h2>
      <table className="memory" aria-label="Memory">
        <tbody>
          {Array.from({ length: 16 }, (_, row) => (
            <tr key={row}>
              <th className="val">{hex2(row * 16)}</th>
              {Array.from({ length: 16 }, (_, col) => {
                const a = row * 16 + col;
                const cls = [
                  a === view.pc ? 'pc' : '',
                  a === view.sp && view.sp < 0xf0 ? 'sp' : '',
                  changed(a) ? 'changed' : '',
                ].join(' ');
                return (
                  <td key={col} className={`val ${cls}`.trim()}>
                    {a >= 0xf0 ? '··' : hex2(view.memory[a]!)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">PC is outlined; SP is underlined. Addresses F0 to FF are I/O.</p>
    </section>
  );
}

export function ProgramBench({ unit, spec: given }: { unit: Unit; spec: ProgramSpec }) {
  // A hex puzzle takes assembly too once the player has passed its asm_after puzzle.
  const after = given.program_tests.asm_after;
  const asmOpen = useGame((s) => after !== undefined && puzzleProgress(s.progress, after).passed);
  const spec = useMemo(() => {
    if (asmOpen || after === undefined) return given;
    const tests = { ...given.program_tests };
    delete tests.asm_after;
    return { ...given, program_tests: tests };
  }, [given, asmOpen, after]);
  const bundle = useGame((s) => s.bundle)!;
  const open = useGame((s) => s.open);
  const record = useGame((s) => s.record);
  const { puzzle, section } = unit;
  useOpenedOnce(puzzle);
  const t = spec.program_tests;
  const key = unitKey(puzzle.id, section);
  const assisted = useGame((s) => puzzleProgress(s.progress, puzzle.id, section).assisted);
  const startSource = useMemo(() => {
    const src = section === undefined ? puzzle : puzzle.sections?.find((s) => s.id === section);
    const start = src?.start_program;
    return start !== undefined
      ? (bundle.programs[start] ?? '')
      : t.format === 'hex'
        ? '; One byte is two hex digits, for example 90 05.\n'
        : '; Write your program here.\n';
  }, [bundle, puzzle, section, t.format]);
  const [source, setSource] = useState(() => {
    const st = useGame.getState();
    const last = puzzleProgress(st.progress, puzzle.id, section).last;
    return st.drafts[key] ?? last?.program ?? startSource;
  });
  const fmt = asmOpen ? formatOfText(source, t.format) : t.format;
  const [caseIndex, setCaseIndex] = useState(0);
  const cpu = useMemo(() => compileCpu(bundle.netlists[t.cpu]!), [bundle, t.cpu]);
  // Loading the program again (Reset) makes a new machine.
  const [loads, setLoads] = useState(0);
  const machine = useMemo(() => {
    void loads;
    const r = readProgram(source, fmt);
    if (!r.ok) return null;
    const c = t.cases[caseIndex]!;
    const mem = r.program.image.slice();
    for (const b of c.data ?? []) b.bytes.forEach((x, k) => (mem[b.at + k] = x));
    return new Computer(cpu, mem, c.switches ?? 0, c.switch_changes ?? [], t.cache);
  }, [source, fmt, t, caseIndex, cpu, loads]);
  // The machine changes in place; this counter makes the view render again.
  const [, setTicks] = useState(0);
  const view = machine?.view() ?? null;
  const [prev, setPrev] = useState<{ m: Computer; v: MachineView } | null>(null);
  const [running, setRunning] = useState(false);
  const [breaks, setBreaks] = useState<ReadonlySet<number>>(new Set());
  const [speed, setSpeed] = useState(() => useSettings.getState().settings.runSpeed);
  const [report, setReport] = useState<ProgramReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [grading, setGrading] = useState(false);
  const [closed, setClosed] = useState<ProgramReport | null>(null);
  const where = { puzzle: puzzle.id, ...(section !== undefined ? { section } : {}) };
  const usesIo = t.cases.some(
    (c) =>
      c.switches !== undefined ||
      c.switch_changes !== undefined ||
      c.expect.leds !== undefined ||
      c.expect.display !== undefined ||
      c.expect.shown !== undefined,
  );

  /** Loads the program and the data of the chosen case into a new machine. */
  const reset = useCallback(() => {
    setRunning(false);
    setPrev(null);
    setLoads((n) => n + 1);
  }, []);

  const act = useCallback(
    (f: (m: Computer) => void) => {
      if (!machine) return;
      const before = machine.view();
      f(machine);
      setPrev({ m: machine, v: before });
      setTicks((n) => n + 1);
    },
    [machine],
  );

  // Run: one instruction per tick at the chosen speed, or many per frame at full speed.
  useEffect(() => {
    if (!running) return;
    const m = machine;
    if (!m) return;
    const stop = () => setRunning(false);
    if (speed === 0) {
      let raf = 0;
      const frame = () => {
        // Whole instructions, so a breakpoint is seen before its instruction runs.
        const target = Math.min(m.cycles + 400, t.max_cycles);
        let hit = false;
        while (!m.halted && !m.view().fault && m.cycles < target) {
          m.stepInstruction();
          if (breaks.has(m.view().pc)) {
            hit = true;
            break;
          }
        }
        const done = hit || m.halted || m.view().fault || m.cycles >= t.max_cycles;
        // With less motion, the panel shows only the end, not a blinking blur.
        if (done || !motionReduced()) setTicks((n) => n + 1);
        if (done) stop();
        else raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      return () => cancelAnimationFrame(raf);
    }
    const timer = setInterval(
      () => {
        act((x) => x.stepInstruction());
        if (m.halted || m.view().fault || m.cycles >= t.max_cycles || breaks.has(m.view().pc))
          stop();
      },
      1000 / (motionReduced() ? Math.min(speed, 2) : speed),
    );
    return () => clearInterval(timer);
  }, [running, speed, act, machine, t.max_cycles, breaks]);

  // Draft autosave. The untouched start text is no draft: a draft would hide the last program
  // that ran (architect review 2026-12-10 #11). Leaving the bench saves the latest text at once.
  const draftText = source === startSource ? null : source;
  const latestDraft = useRef(draftText);
  useEffect(() => {
    latestDraft.current = draftText;
    const timer = setTimeout(() => useGame.getState().saveDraft(key, draftText), DRAFT_DELAY);
    return () => clearTimeout(timer);
  }, [key, draftText]);
  useEffect(() => () => useGame.getState().saveDraft(key, latestDraft.current), [key]);

  const runTests = useCallback(async () => {
    setGrading(true);
    const res = await gradeProgramInWorker(source, spec, bundle.netlists, bundle.programs);
    setGrading(false);
    setError(res.error);
    setReport(res.report);
    if (!res.report) return;
    const first = res.report.firstFailure;
    if (first !== null) setCaseIndex(first);
    void record({
      type: 'attempt',
      ...where,
      content_version: bundle.content_version,
      status: res.report.status,
      stars: res.report.stars,
      gate_count: null,
      depth: null,
      program: source,
      ...(res.report.misconceptions.length > 0
        ? { errors: [...new Set(res.report.misconceptions.map((m) => m.error_type))] }
        : {}),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, spec, bundle, record]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 't') void runTests();
      else if (k === 's') act((m) => m.stepInstruction());
      else if (k === 'c') act((m) => m.step());
      else if (k === 'b') act((m) => m.back());
      else if (k === 'r') reset();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runTests, act, reset]);

  const next = useMemo(() => {
    const i = bundle.puzzles.findIndex((p) => p.id === puzzle.id);
    return bundle.puzzles[i + 1] ?? null;
  }, [bundle, puzzle.id]);
  const moment = report?.status === 'pass' && closed !== report;
  const onRebuild = () => {
    if (!window.confirm('Clear the program and write it again without help?')) return;
    void record({ type: 'rebuild_started', ...where });
    setSource(startSource);
  };
  const errorNames = Object.fromEntries(bundle.errors.map((e) => [e.id, e.name]));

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
      <div className="program-bench">
        <section className="program-editor" aria-label="Program">
          <h2>
            {asmOpen
              ? 'Machine code (hex) or assembly'
              : t.format === 'hex'
                ? 'Machine code (hex)'
                : 'Assembly'}
          </h2>
          {asmOpen && (
            <p className="note">
              The assembler is open: write assembly with labels, or keep writing bytes.
            </p>
          )}
          <textarea
            aria-label="Program text"
            spellCheck={false}
            value={source}
            onChange={(e) => {
              setRunning(false);
              setSource(e.target.value);
            }}
          />
          <Listing
            source={source}
            format={fmt}
            breaks={breaks}
            pc={view?.pc ?? null}
            onToggle={(at) => {
              const next = new Set(breaks);
              if (next.has(at)) next.delete(at);
              else next.add(at);
              setBreaks(next);
            }}
          />
          {moment && report && (
            <PassMoment
              stars={hasStars(unit.puzzle, unit.section) ? report.stars : 0}
              slip={{
                rows: report.cases.map((c) => `${c.name}: ${c.cycles} cycles`),
                foot: `${report.bytes} bytes · ${report.cycles} cycles`,
              }}
              title={unit.title}
              lockId={unit.lockId}
              assisted={assisted}
              onClose={() => setClosed(report)}
            />
          )}
        </section>
        <div className="machine-col">
          <div className="row controls">
            <label>
              Case{' '}
              <select
                value={caseIndex}
                onChange={(e) => {
                  setRunning(false);
                  setCaseIndex(Number(e.target.value));
                }}
                aria-label="Test case to load"
              >
                {t.cases.map((c, i) => (
                  <option key={i} value={i}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <button onClick={reset} title="Load the program again (R)">
              Reset <kbd aria-hidden="true">R</kbd>
            </button>
          </div>
          <div className="row controls">
            <button
              onClick={() => act((m) => m.stepInstruction())}
              disabled={!view || view.halted}
              title="Run one instruction (S)"
            >
              Step <kbd aria-hidden="true">S</kbd>
            </button>
            <button
              onClick={() => act((m) => m.step())}
              disabled={!view || view.halted}
              title="Run one clock cycle (C)"
            >
              Cycle <kbd aria-hidden="true">C</kbd>
            </button>
            <button
              onClick={() => act((m) => m.back())}
              disabled={!view}
              title="Step back one cycle (B)"
            >
              Back <kbd aria-hidden="true">B</kbd>
            </button>
          </div>
          <div className="row controls">
            <button
              onClick={() => setRunning(!running)}
              aria-pressed={running}
              disabled={!view || view.halted}
            >
              {running ? 'Stop' : 'Run'}
            </button>
            <label className="speed">
              Speed
              <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                {SPEEDS.map((v) => (
                  <option key={v} value={v}>
                    {v === 0 ? 'Full' : `${v} per second`}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {view ? (
            <MachinePanel
              view={view}
              prev={prev?.m === machine ? prev.v : null}
              usesIo={usesIo}
              usesMac={t.mac === true}
              cpuPath={spec.program_tests.cpu}
              running={running}
              onSwitch={(b) => act((m) => m.setSwitches(m.switchesNow() ^ (1 << b)))}
            />
          ) : (
            <p className="note">Fix the program errors to load it into the machine.</p>
          )}
        </div>
        <aside className="status">
          <button
            className="primary run-tests"
            onClick={() => void runTests()}
            disabled={grading}
            title="Run tests (T)"
          >
            {grading ? 'Running…' : 'Run tests'} <kbd aria-hidden="true">T</kbd>
          </button>
          {error && <p className="bad">{error}</p>}
          {report && report.status === 'invalid' && (
            <p className="bad">The program has errors. Fix them, then run the tests again.</p>
          )}
          {report && report.status !== 'invalid' && (
            <section className="report" aria-label="Test report">
              <h2>Tests</h2>
              <ol className="cases">
                {report.cases.map((c, i) => (
                  <li key={i} className={c.pass ? 'ok' : 'fail'}>
                    <button className="link" onClick={() => setCaseIndex(i)} title="Load this case">
                      {c.pass ? '✓' : '✗'} {c.name}
                    </button>
                    <span className="note"> · {c.cycles} cycles</span>
                    {!c.pass && <p className="bad">{c.wrong}</p>}
                  </li>
                ))}
              </ol>
              {report.status === 'pass' && (
                <p className="note">
                  {report.bytes} bytes · {report.cycles} cycles in all
                  {report.misses !== null && ` · ${report.misses} cache misses`}
                </p>
              )}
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
