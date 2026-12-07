/**
 * Test runner: runs test vectors against a compiled circuit, or against any other behavior
 * (for example a wrong answer written as an expression).
 * Results are a pure function of the target and the vectors.
 */
import type { CompiledCircuit, CompiledPin } from './compile.ts';
import { evaluate, type PinValues } from './evaluate.ts';
import { outputsOf, powerUp, settle } from './sequential.ts';

export interface TestVector {
  inputs: PinValues;
  expected: PinValues;
}

export interface VectorResult {
  index: number;
  inputs: PinValues;
  expected: PinValues;
  actual: PinValues;
  passed: boolean;
  /** Output pins whose value is wrong, in pin order. */
  wrongOutputs: string[];
  /** Sequential tests: the circuit did not settle in this row (it oscillates). The row fails. */
  unstable?: true;
}

export interface TestReport {
  passed: boolean;
  total: number;
  failed: number;
  /** Index of the first failing vector, or null if all pass. */
  firstFailure: number | null;
  results: VectorResult[];
}

/** Most input bits that an exhaustive test may have (2^16 = 65,536 vectors). */
export const MAX_EXHAUSTIVE_BITS = 16;

export type ExpectedFn = (inputs: PinValues) => PinValues;

/** Anything that maps input values to output values. */
export interface Behavior {
  /** Output pin names, in pin order. */
  outputs: readonly string[];
  run: ExpectedFn;
  /** Sequential behaviors: forget the state (power-up again on the next run). */
  reset?: () => void;
  /** Sequential behaviors: false if the last run did not settle. */
  stable?: () => boolean;
}

/**
 * A circuit with state (sequential.ts): each run applies the inputs to the state of the run
 * before it. The first run after reset() powers the circuit up.
 */
export function sequentialBehavior(circuit: CompiledCircuit, clock?: string): Behavior {
  let values: Uint8Array | null = null;
  let stable = true;
  let last: PinValues = {};
  const step = (inputs: PinValues) => {
    if (values === null) {
      const r = powerUp(circuit, inputs);
      values = r.values;
      stable = r.stable;
    } else stable = settle(circuit, values, inputs).stable && stable;
  };
  return {
    outputs: circuit.outputs.map((p) => p.name),
    run: (inputs) => {
      if (clock === undefined) {
        stable = true;
        step(inputs);
      } else {
        // One clock cycle: the clock falls (old inputs), the inputs change, the clock rises.
        stable = true;
        if (values !== null) step({ ...last, [clock]: 0 });
        step({ ...inputs, [clock]: 0 });
        step({ ...inputs, [clock]: 1 });
        last = inputs;
      }
      return outputsOf(circuit, values!);
    },
    reset: () => {
      values = null;
      stable = true;
      last = {};
    },
    stable: () => stable,
  };
}

export function circuitBehavior(circuit: CompiledCircuit): Behavior {
  return {
    outputs: circuit.outputs.map((p) => p.name),
    run: (inputs) => evaluate(circuit, inputs),
  };
}

function asBehavior(target: CompiledCircuit | Behavior): Behavior {
  return 'gates' in target ? circuitBehavior(target) : target;
}

export function runVectors(
  target: CompiledCircuit | Behavior,
  vectors: readonly TestVector[],
): TestReport {
  const behavior = asBehavior(target);
  behavior.reset?.();
  const results: VectorResult[] = [];
  let failed = 0;
  let firstFailure: number | null = null;
  vectors.forEach((v, index) => {
    const actual = behavior.run(v.inputs);
    const unstable = behavior.stable?.() === false;
    const wrongOutputs = behavior.outputs.filter(
      (name) => name in v.expected && (unstable || v.expected[name] !== actual[name]),
    );
    const passed = wrongOutputs.length === 0 && !unstable;
    if (!passed) {
      failed++;
      if (firstFailure === null) firstFailure = index;
    }
    results.push({
      index,
      inputs: v.inputs,
      expected: v.expected,
      actual,
      passed,
      wrongOutputs,
      ...(unstable ? { unstable: true as const } : {}),
    });
  });
  return { passed: failed === 0, total: vectors.length, failed, firstFailure, results };
}

/**
 * Every input combination, in truth-table order: the first input pin is the most significant.
 * For inputs A, B the order is 00, 01, 10, 11.
 */
export function allInputCombinations(
  pins: readonly Pick<CompiledPin, 'name' | 'width'>[],
): PinValues[] {
  const totalBits = pins.reduce((n, p) => n + p.width, 0);
  if (totalBits > MAX_EXHAUSTIVE_BITS) {
    throw new RangeError(
      `Exhaustive tests allow at most ${MAX_EXHAUSTIVE_BITS} input bits, not ${totalBits}.`,
    );
  }
  const rows: PinValues[] = [];
  for (let n = 0; n < 2 ** totalBits; n++) {
    const row: PinValues = {};
    let shift = totalBits;
    for (const p of pins) {
      shift -= p.width;
      row[p.name] = Math.floor(n / 2 ** shift) % 2 ** p.width;
    }
    rows.push(row);
  }
  return rows;
}

/** Builds exhaustive vectors for the circuit's inputs from an expected-output function. */
export function exhaustiveVectors(circuit: CompiledCircuit, expected: ExpectedFn): TestVector[] {
  return allInputCombinations(circuit.inputs).map((inputs) => ({
    inputs,
    expected: expected(inputs),
  }));
}

export function runExhaustive(circuit: CompiledCircuit, expected: ExpectedFn): TestReport {
  return runVectors(circuit, exhaustiveVectors(circuit, expected));
}
