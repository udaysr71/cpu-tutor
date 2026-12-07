/**
 * Grading of program puzzles (World 6): a program runs on the course CPU in the Computer, and
 * each test case checks registers, memory and I/O after the program halts.
 *
 * The grade is a pure function of the spec, the program text and the CPU netlist the spec names
 * (CLAUDE.md rule 4: the same engine runs the editor, the grader and the content checks).
 */
import { compile, type CompiledCircuit } from './compile.ts';
import { GradeSpecError } from './grade.ts';
import { readProgram, type AsmError, type ProgramFormat } from './isa.ts';
import type { Netlist } from './netlist.ts';
import type { MisconceptionRule, StarTargets } from './puzzle.ts';
import {
  Computer,
  CPU_INPUTS,
  CPU_OUTPUTS,
  type MachineView,
  type SwitchChange,
} from './system.ts';

/** Bytes at an address: data a case puts in memory, or memory it expects. */
export interface MemoryBlock {
  at: number;
  bytes: number[];
}

export interface ProgramExpect {
  R0?: number;
  R1?: number;
  R2?: number;
  R3?: number;
  /** The stack pointer after HALT: F0 when every PUSH had its POP. */
  SP?: number;
  mem?: MemoryBlock[];
  leds?: number;
  display?: number;
  /** Every value written to the display, in order. */
  shown?: number[];
  /** Default true: the program must reach HALT. */
  halted?: boolean;
}

export interface ProgramCase {
  name: string;
  data?: MemoryBlock[];
  switches?: number;
  /** Switch changes over time: from each cycle on, the switches read the value. */
  switch_changes?: SwitchChange[];
  expect: ProgramExpect;
}

export interface ProgramTests {
  format: ProgramFormat;
  /** Path of the CPU netlist the program runs on. */
  cpu: string;
  max_cycles: number;
  cases: ProgramCase[];
}

/** The fields the program grader needs: a program puzzle and a program boss section have them. */
export interface ProgramSpec {
  program_tests: ProgramTests;
  stars?: StarTargets;
  misconceptions?: MisconceptionRule[];
}

export interface ProgramContext {
  netlists: Readonly<Record<string, Netlist>>;
  /** Program texts that a spec refers to (misconception programs), by content path. */
  programs?: Readonly<Record<string, string>>;
}

export interface CaseResult {
  name: string;
  pass: boolean;
  cycles: number;
  halted: boolean;
  fault: string | null;
  /** The first check that failed, as text, for example "R0 = 0x0C, expected 0x0F". */
  wrong: string | null;
  view: MachineView;
}

export interface ProgramReport {
  status: 'pass' | 'fail' | 'invalid';
  errors: AsmError[];
  cases: CaseResult[];
  firstFailure: number | null;
  /** Bytes of the program, and the cycles of all cases together. */
  bytes: number | null;
  cycles: number | null;
  stars: number;
  misconceptions: { error_type: string; hint: string }[];
}

const cpuCache = new WeakMap<Netlist, CompiledCircuit>();

/** Compiles a CPU netlist once and checks its pins. */
export function compileCpu(n: Netlist): CompiledCircuit {
  const hit = cpuCache.get(n);
  if (hit) return hit;
  const r = compile(n, { sequential: true });
  if (!r.ok) throw new GradeSpecError(`CPU netlist "${n.name}" does not compile.`);
  for (const pin of [...CPU_INPUTS, ...CPU_OUTPUTS]) {
    const list = CPU_INPUTS.includes(pin) ? r.circuit.inputs : r.circuit.outputs;
    if (!list.some((p) => p.name === pin.name && p.width === pin.width))
      throw new GradeSpecError(
        `CPU netlist "${n.name}" has no pin ${pin.name} (${pin.width} bit).`,
      );
  }
  cpuCache.set(n, r.circuit);
  return r.circuit;
}

const h = (n: number) => `0x${n.toString(16).toUpperCase().padStart(2, '0')}`;

/** The first expectation that the machine does not meet, or null. */
function check(v: MachineView, e: ProgramExpect): string | null {
  const halted = e.halted ?? true;
  if (v.fault) return v.fault;
  if (halted && !v.halted) return 'The program does not reach HALT.';
  for (const [i, r] of (['R0', 'R1', 'R2', 'R3'] as const).entries()) {
    const want = e[r];
    if (want !== undefined && v.regs[i] !== want)
      return `${r} = ${h(v.regs[i]!)}, expected ${h(want)}`;
  }
  if (e.SP !== undefined && v.sp !== e.SP) return `SP = ${h(v.sp)}, expected ${h(e.SP)}`;
  for (const b of e.mem ?? [])
    for (const [k, want] of b.bytes.entries()) {
      const got = v.memory[b.at + k]!;
      if (got !== want) return `[${h(b.at + k)}] = ${h(got)}, expected ${h(want)}`;
    }
  if (e.leds !== undefined && v.leds !== e.leds)
    return `LEDs = ${h(v.leds)}, expected ${h(e.leds)}`;
  if (e.display !== undefined && v.display !== e.display)
    return `Display = ${v.display === null ? 'blank' : h(v.display)}, expected ${h(e.display)}`;
  if (e.shown !== undefined) {
    const got = v.shown;
    const i = e.shown.findIndex((x, k) => got[k] !== x);
    if (i >= 0 || got.length !== e.shown.length)
      return `Display showed ${got.map(h).join(' ') || 'nothing'}, expected ${e.shown.map(h).join(' ')}`;
  }
  return null;
}

/** Runs one case. */
export function runCase(
  cpu: CompiledCircuit,
  image: readonly number[],
  c: ProgramCase,
  maxCycles: number,
): CaseResult {
  const mem = image.slice();
  for (const b of c.data ?? []) b.bytes.forEach((x, k) => (mem[b.at + k] = x));
  const m = new Computer(cpu, mem, c.switches ?? 0, c.switch_changes ?? []);
  m.run(maxCycles);
  const view = m.view();
  const wrong = check(view, c.expect);
  return {
    name: c.name,
    pass: wrong === null,
    cycles: m.cycles,
    halted: view.halted,
    fault: view.fault,
    wrong,
    view,
  };
}

export function programStars(targets: StarTargets | undefined, bytes: number, cycles: number) {
  const counts: number[] = [];
  if (targets?.bytes) counts.push(targets.bytes.filter((t) => bytes <= t).length);
  if (targets?.cycles) counts.push(targets.cycles.filter((t) => cycles <= t).length);
  if (counts.length === 0) return 1;
  return Math.max(1, Math.min(...counts));
}

/** What went wrong in each case: two programs with the same signature make the same mistake. */
const signature = (cases: readonly CaseResult[]) => cases.map((c) => c.wrong ?? 'ok').join('|');

/** Signatures of misconception programs, per spec and program text (they never change). */
const signatureCache = new WeakMap<ProgramTests, Map<string, string | null>>();
function knownSignature(cpu: CompiledCircuit, t: ProgramTests, text: string): string | null {
  let m = signatureCache.get(t);
  if (!m) signatureCache.set(t, (m = new Map()));
  let sig = m.get(text);
  if (sig === undefined) {
    const w = readProgram(text, t.format);
    sig = w.ok
      ? signature(t.cases.map((c) => runCase(cpu, w.program.image, c, t.max_cycles)))
      : null;
    m.set(text, sig);
  }
  return sig;
}

export function gradeProgram(
  spec: ProgramSpec,
  source: string,
  ctx: ProgramContext,
): ProgramReport {
  const t = spec.program_tests;
  const cpuNet = ctx.netlists[t.cpu];
  if (!cpuNet) throw new GradeSpecError(`CPU netlist "${t.cpu}" is missing.`);
  const cpu = compileCpu(cpuNet);
  const report: ProgramReport = {
    status: 'invalid',
    errors: [],
    cases: [],
    firstFailure: null,
    bytes: null,
    cycles: null,
    stars: 0,
    misconceptions: [],
  };
  const asm = readProgram(source, t.format);
  if (!asm.ok) {
    report.errors = asm.errors;
    return report;
  }
  const { image, used } = asm.program;
  if (used.length === 0) {
    report.errors = [{ line: 1, message: 'The program is empty.' }];
    return report;
  }
  report.cases = t.cases.map((c) => runCase(cpu, image, c, t.max_cycles));
  const first = report.cases.findIndex((c) => !c.pass);
  report.firstFailure = first < 0 ? null : first;
  report.status = first < 0 ? 'pass' : 'fail';
  report.bytes = used.length;
  report.cycles = report.cases.reduce((n, c) => n + c.cycles, 0);
  if (report.status === 'pass')
    report.stars = programStars(spec.stars, report.bytes, report.cycles);
  else {
    // A known mistake: a listed wrong program that fails every case in the same way.
    const mine = signature(report.cases);
    for (const m of spec.misconceptions ?? []) {
      const path = m.match.program_equals;
      const text = path === undefined ? undefined : ctx.programs?.[path];
      if (text === undefined) continue;
      if (knownSignature(cpu, t, text) === mine)
        report.misconceptions.push({ error_type: m.error_type, hint: m.hint });
    }
  }
  return report;
}
