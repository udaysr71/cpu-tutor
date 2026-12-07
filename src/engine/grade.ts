/**
 * Grading: one puzzle (or boss section) plus one player netlist gives one report.
 *
 * The grade is a pure function of the spec, the netlist and the netlists the spec names.
 * The app, the grade CLI and the content build all call this function (CLAUDE.md rule 4).
 */
import { createRng } from '../core/rng.ts';
import { compile, type CompiledCircuit } from './compile.ts';
import type { PinValues } from './evaluate.ts';
import { evalExpr, parseAssignments, parseExpression, variablesOf } from './expr.ts';
import { evalFormula, formulaVariables, parseFormulas, wrap } from './formula.ts';
import type { Netlist, NetlistError, PinDef } from './netlist.ts';
import type { GradeSpec, MisconceptionRule, StarTargets } from './puzzle.ts';
import {
  allInputCombinations,
  circuitBehavior,
  MAX_EXHAUSTIVE_BITS,
  runVectors,
  sequentialBehavior,
  type Behavior,
  type TestReport,
  type TestVector,
} from './testRunner.ts';

/** Netlists that a spec refers to (reference circuits, misconception circuits), by content path. */
export interface GradeContext {
  netlists: Readonly<Record<string, Netlist>>;
}

/** A fault in the puzzle content, not in the player's circuit. The content build reports these. */
export class GradeSpecError extends Error {
  override name = 'GradeSpecError';
}

export type GradeIssueCode = 'netlist-error' | 'pin-mismatch' | 'part-not-allowed';

export interface GradeIssue {
  code: GradeIssueCode;
  message: string;
  refs: string[];
}

export interface MisconceptionHit {
  error_type: string;
  hint: string;
}

export interface GradeReport {
  /** invalid = the circuit cannot be tested (it does not compile, has wrong pins or uses a part that is not allowed). */
  status: 'pass' | 'fail' | 'invalid';
  issues: GradeIssue[];
  netlistErrors: NetlistError[];
  tests: TestReport | null;
  /** Index of the first hidden vector in tests.results. Hidden rows must not be shown in full. */
  hiddenFrom: number;
  gateCount: number | null;
  depth: number | null;
  /** 0 if not passed, else 1 to 3. */
  stars: number;
  misconceptions: MisconceptionHit[];
}

function samePins(a: readonly PinDef[], b: readonly PinDef[]): boolean {
  const key = (pins: readonly PinDef[]) =>
    pins
      .map((p) => `${p.name}:${p.width}`)
      .sort()
      .join(',');
  return key(a) === key(b);
}

function getNetlist(ctx: GradeContext, path: string): Netlist {
  const n = ctx.netlists[path];
  if (!n) throw new GradeSpecError(`Netlist "${path}" is not loaded.`);
  return n;
}

/** True for clocked tests: circuits keep a state between rows and may have feedback. */
export const isSequential = (spec: Pick<GradeSpec, 'tests'>): boolean =>
  spec.tests.mode === 'clocked';

/** The behavior of a compiled circuit under this spec: with state for clocked tests. */
export const specBehavior = (spec: Pick<GradeSpec, 'tests'>, c: CompiledCircuit): Behavior =>
  isSequential(spec) ? sequentialBehavior(c, spec.tests.clock) : circuitBehavior(c);

/** Compiles a netlist the content refers to. A broken content netlist is a spec error. */
export function compileContentNetlist(
  ctx: GradeContext,
  path: string,
  sequential = false,
): CompiledCircuit {
  const r = compile(getNetlist(ctx, path), { sequential });
  if (!r.ok) {
    throw new GradeSpecError(
      `Netlist "${path}" does not compile: ${r.errors.map((e) => e.message).join(' ')}`,
    );
  }
  return r.circuit;
}

/**
 * Behavior of an expression for the given pins.
 * With "=" it is a list of assignments that must cover every output pin.
 * Without "=" it is one expression for the only output pin.
 */
export function behaviorFromExpression(
  text: string,
  pins: { inputs: readonly PinDef[]; outputs: readonly PinDef[] },
): Behavior {
  const outputs = pins.outputs.map((p) => p.name);
  const inputNames = new Set(pins.inputs.map((p) => p.name));
  for (const p of [...pins.inputs, ...pins.outputs]) {
    if (p.width !== 1) {
      throw new GradeSpecError(
        `Expressions work on 1-bit pins only; pin "${p.name}" has ${p.width} bits. Use a reference netlist.`,
      );
    }
  }
  let assignments;
  try {
    assignments = text.includes('=')
      ? parseAssignments(text)
      : outputs.length === 1
        ? [{ output: outputs[0]!, expr: parseExpression(text) }]
        : null;
  } catch (e) {
    throw new GradeSpecError(`Expression "${text}": ${(e as Error).message}`);
  }
  if (!assignments)
    throw new GradeSpecError(
      `Expression "${text}" needs "OUT = ..." assignments: the puzzle has several outputs.`,
    );
  const assigned = assignments.map((a) => a.output).sort();
  if (assigned.join(',') !== [...outputs].sort().join(',')) {
    throw new GradeSpecError(
      `Expression "${text}" assigns [${assigned.join(', ')}], but the outputs are [${outputs.join(', ')}].`,
    );
  }
  for (const a of assignments) {
    for (const v of variablesOf(a.expr)) {
      if (!inputNames.has(v))
        throw new GradeSpecError(`Expression "${text}" reads "${v}", which is not an input pin.`);
    }
  }
  return {
    outputs,
    run: (inputs) =>
      Object.fromEntries(assignments.map((a) => [a.output, evalExpr(a.expr, inputs)])),
  };
}

/**
 * Behavior of integer formulas (formula.ts) for the given pins: one assignment per output pin.
 * Each output wraps to its pin width.
 */
export function behaviorFromFormula(
  text: string,
  pins: { inputs: readonly PinDef[]; outputs: readonly PinDef[] },
): Behavior {
  const outputs = pins.outputs.map((p) => p.name);
  const widths = new Map(pins.outputs.map((p) => [p.name, p.width]));
  const inputNames = new Set(pins.inputs.map((p) => p.name));
  let assignments;
  try {
    assignments = parseFormulas(text);
  } catch (e) {
    throw new GradeSpecError(`Formula "${text}": ${(e as Error).message}`);
  }
  const assigned = assignments.map((a) => a.output).sort();
  if (assigned.join(',') !== [...outputs].sort().join(',')) {
    throw new GradeSpecError(
      `Formula "${text}" assigns [${assigned.join(', ')}], but the outputs are [${outputs.join(', ')}].`,
    );
  }
  for (const a of assignments)
    for (const v of formulaVariables(a.formula))
      if (!inputNames.has(v))
        throw new GradeSpecError(`Formula "${text}" reads "${v}", which is not an input pin.`);
  return {
    outputs,
    run: (inputs) =>
      Object.fromEntries(
        assignments.map((a) => [
          a.output,
          wrap(evalFormula(a.formula, inputs), widths.get(a.output)!),
        ]),
      ),
  };
}

/** The behavior the tests expect: from `expected`, `formula` or the `reference` netlist. */
export function expectedBehavior(spec: GradeSpec, ctx: GradeContext): Behavior {
  const { expected, formula, reference } = spec.tests;
  if (expected !== undefined) return behaviorFromExpression(expected, spec.pins);
  if (formula !== undefined) return behaviorFromFormula(formula, spec.pins);
  if (reference !== undefined) {
    const c = compileContentNetlist(ctx, reference, isSequential(spec));
    if (!samePins(c.inputs, spec.pins.inputs) || !samePins(c.outputs, spec.pins.outputs)) {
      throw new GradeSpecError(
        `Reference netlist "${reference}" has different pins from the puzzle.`,
      );
    }
    return specBehavior(spec, c);
  }
  throw new GradeSpecError('Tests need "expected", "formula" or "reference".');
}

function checkRow(
  row: PinValues,
  pins: readonly PinDef[],
  what: string,
  requireAll: boolean,
): void {
  const byName = new Map(pins.map((p) => [p.name, p]));
  for (const [name, v] of Object.entries(row)) {
    const p = byName.get(name);
    if (!p) throw new GradeSpecError(`${what} names "${name}", which is not a pin.`);
    if (!Number.isInteger(v) || v < 0 || v >= 2 ** p.width) {
      throw new GradeSpecError(`${what}: value ${v} does not fit pin "${name}" (${p.width} bit).`);
    }
  }
  if (requireAll) {
    for (const p of pins)
      if (!(p.name in row)) throw new GradeSpecError(`${what} has no value for "${p.name}".`);
  }
}

/**
 * Seeded random input rows: the same seed always gives the same rows.
 * Each pin takes a uniform value in [0, 2^width - 1], pins in declared order.
 */
export function seededRandomInputs(
  pins: readonly PinDef[],
  seed: number,
  count: number,
): PinValues[] {
  const rng = createRng(seed);
  const rows: PinValues[] = [];
  for (let i = 0; i < count; i++) {
    const row: PinValues = {};
    for (const p of pins) row[p.name] = rng.int(0, 2 ** p.width - 1);
    rows.push(row);
  }
  return rows;
}

/** Visible test vectors, then hidden ones. */
export function buildVectors(
  spec: GradeSpec,
  ctx: GradeContext,
): { vectors: TestVector[]; hiddenFrom: number } {
  const { tests, pins } = spec;
  const withExpected = (rows: PinValues[]): TestVector[] => {
    const exp = expectedBehavior(spec, ctx);
    return rows.map((inputs) => ({ inputs, expected: exp.run(inputs) }));
  };
  let vectors: TestVector[];
  switch (tests.mode) {
    case 'exhaustive': {
      const bits = pins.inputs.reduce((n, p) => n + p.width, 0);
      if (bits > MAX_EXHAUSTIVE_BITS) {
        throw new GradeSpecError(
          `Exhaustive tests allow ${MAX_EXHAUSTIVE_BITS} input bits; this puzzle has ${bits}. Use seeded_random.`,
        );
      }
      vectors = withExpected(allInputCombinations(pins.inputs));
      break;
    }
    case 'vectors':
      vectors = (tests.vectors ?? []).map((v, i) => {
        checkRow(v.inputs, pins.inputs, `Vector ${i} inputs`, true);
        checkRow(v.expected, pins.outputs, `Vector ${i} expected`, false);
        return { inputs: v.inputs, expected: v.expected };
      });
      if (vectors.length === 0)
        throw new GradeSpecError('Mode "vectors" needs at least one vector.');
      break;
    case 'seeded_random': {
      if (tests.seed === undefined || tests.count === undefined)
        throw new GradeSpecError('Mode "seeded_random" needs seed and count.');
      const edges = tests.edge_cases ?? [];
      edges.forEach((row, i) => checkRow(row, pins.inputs, `Edge case ${i}`, true));
      vectors = withExpected([
        ...edges,
        ...seededRandomInputs(pins.inputs, tests.seed, tests.count),
      ]);
      break;
    }
    case 'clocked': {
      // Rows run in order on one circuit state. Expected outputs come from the rows, or from a
      // reference netlist run through the same rows (then seeded random rows may follow).
      if (
        tests.clock !== undefined &&
        !pins.inputs.some((p) => p.name === tests.clock && p.width === 1)
      )
        throw new GradeSpecError(`Clock "${tests.clock}" must be a 1-bit input pin.`);
      const dataPins = pins.inputs.filter((p) => p.name !== tests.clock);
      const rows = (tests.vectors ?? []).map((v, i) => {
        checkRow(v.inputs, dataPins, `Step ${i} inputs`, true);
        checkRow(v.expected, pins.outputs, `Step ${i} expected`, false);
        return v;
      });
      const random =
        tests.seed !== undefined && tests.count !== undefined
          ? seededRandomInputs(dataPins, tests.seed, tests.count)
          : [];
      if (rows.length + random.length === 0)
        throw new GradeSpecError('Mode "clocked" needs at least one step.');
      if (tests.reference !== undefined) {
        const exp = expectedBehavior(spec, ctx);
        exp.reset?.();
        vectors = [...rows.map((r) => r.inputs), ...random].map((inputs) => ({
          inputs,
          expected: exp.run(inputs),
        }));
      } else {
        if (random.length > 0)
          throw new GradeSpecError('Seeded random clocked steps need a reference netlist.');
        vectors = rows.map((r) => ({ inputs: r.inputs, expected: r.expected }));
      }
      break;
    }
  }
  const hiddenFrom = vectors.length;
  (spec.hidden_tests ?? []).forEach((v, i) => {
    checkRow(
      v.inputs,
      pins.inputs.filter((p) => p.name !== spec.tests.clock),
      `Hidden vector ${i} inputs`,
      true,
    );
    checkRow(v.expected, pins.outputs, `Hidden vector ${i} expected`, false);
    vectors.push({ inputs: v.inputs, expected: v.expected });
  });
  return { vectors, hiddenFrom };
}

/**
 * Stars: for each metric with targets [t1, t2, t3], the number of targets met (value ≤ target).
 * The result is the lowest count over the metrics, at least 1 for a pass.
 */
export function starsFor(
  targets: StarTargets | undefined,
  gateCount: number,
  depth: number,
): number {
  const counts: number[] = [];
  if (targets?.gates) counts.push(targets.gates.filter((t) => gateCount <= t).length);
  if (targets?.depth) counts.push(targets.depth.filter((t) => depth <= t).length);
  if (counts.length === 0) return 1;
  return Math.max(1, Math.min(...counts));
}

/** True if both behaviors give the same outputs on every row. */
export function sameBehavior(a: Behavior, b: Behavior, rows: readonly PinValues[]): boolean {
  a.reset?.();
  b.reset?.();
  return rows.every((row) => {
    const x = a.run(row);
    const y = b.run(row);
    return a.outputs.every((name) => x[name] === y[name]);
  });
}

export function misconceptionBehavior(
  rule: MisconceptionRule,
  spec: GradeSpec,
  ctx: GradeContext,
): Behavior {
  const { truth_table_equals: expr, formula_equals: formula, circuit_equals: path } = rule.match;
  if (expr !== undefined) return behaviorFromExpression(expr, spec.pins);
  if (formula !== undefined) return behaviorFromFormula(formula, spec.pins);
  if (path !== undefined)
    return specBehavior(spec, compileContentNetlist(ctx, path, isSequential(spec)));
  throw new GradeSpecError(`Misconception "${rule.error_type}" has no match rule.`);
}

/** Misconception rules whose wrong behavior equals the given behavior on all test rows. */
export function matchMisconceptions(
  spec: GradeSpec,
  ctx: GradeContext,
  behavior: Behavior,
  rows: readonly PinValues[],
): MisconceptionHit[] {
  return (spec.misconceptions ?? [])
    .filter((rule) => sameBehavior(behavior, misconceptionBehavior(rule, spec, ctx), rows))
    .map((rule) => ({ error_type: rule.error_type, hint: rule.hint }));
}

/** Top-level parts that the puzzle does not allow. Chips are allowed by chip name. */
export function disallowedParts(netlist: Netlist, allowed: readonly string[]): string[] {
  const ok = new Set(allowed);
  return netlist.parts.filter((p) => !ok.has(p.type === 'CHIP' ? p.chip : p.type)).map((p) => p.id);
}

export function grade(spec: GradeSpec, netlist: Netlist, ctx: GradeContext): GradeReport {
  const report: GradeReport = {
    status: 'invalid',
    issues: [],
    netlistErrors: [],
    tests: null,
    hiddenFrom: 0,
    gateCount: null,
    depth: null,
    stars: 0,
    misconceptions: [],
  };
  // Build the vectors first: a content fault must surface even for a broken circuit.
  const { vectors, hiddenFrom } = buildVectors(spec, ctx);
  report.hiddenFrom = hiddenFrom;

  const compiled = compile(netlist, { sequential: isSequential(spec) });
  if (!compiled.ok) {
    report.netlistErrors = compiled.errors;
    report.issues.push({ code: 'netlist-error', message: 'The circuit has errors.', refs: [] });
    return report;
  }
  const c = compiled.circuit;
  report.gateCount = c.gateCount;
  report.depth = c.depth;

  if (!samePins(c.inputs, spec.pins.inputs) || !samePins(c.outputs, spec.pins.outputs)) {
    report.issues.push({
      code: 'pin-mismatch',
      message: 'The circuit pins are not the pins of the puzzle.',
      refs: [...c.inputs, ...c.outputs].map((p) => p.name),
    });
  }
  const notAllowed = disallowedParts(netlist, spec.allowed_parts);
  if (notAllowed.length > 0) {
    report.issues.push({
      code: 'part-not-allowed',
      message: 'The circuit uses parts that this puzzle does not allow.',
      refs: notAllowed,
    });
  }
  if (report.issues.length > 0) return report;

  const behavior = specBehavior(spec, c);
  report.tests = runVectors(behavior, vectors);
  if (report.tests.passed) {
    report.status = 'pass';
    report.stars = starsFor(spec.stars, c.gateCount, c.depth);
  } else {
    report.status = 'fail';
    report.misconceptions = matchMisconceptions(
      spec,
      ctx,
      behavior,
      vectors.map((v) => v.inputs),
    );
  }
  return report;
}
