/**
 * Sequential simulation (World 3): circuits with feedback keep a state between steps.
 *
 * Model: every NAND has a delay of one step (unit delay). After the
 * inputs change, the gates whose inputs changed compute their new outputs at the same time from
 * the old values; then the gates that read a changed output; and so on, until nothing changes
 * (the circuit settles) or a step limit is reached (the circuit oscillates, for example an SR
 * latch that leaves its forbidden state).
 *
 * Power-up is defined so that it is deterministic: every signal starts at 0, then the gates
 * settle one at a time in their compiled order. This breaks the tie of a symmetric latch the
 * same way every time.
 *
 * A circuit with no feedback gives the same outputs as evaluate() after every step.
 */
import { SIGNAL_ONE, type CompiledCircuit } from './compile.ts';
import { EvaluationError, readBits, type PinValues } from './evaluate.ts';

/** Gates that read each signal (gate positions in the compiled order). */
const readersCache = new WeakMap<CompiledCircuit, Int32Array[]>();
function readersOf(c: CompiledCircuit): Int32Array[] {
  let r = readersCache.get(c);
  if (!r) {
    const lists: number[][] = Array.from({ length: c.signalCount }, () => []);
    const g = c.gates;
    for (let i = 0; i < g.length / 3; i++) {
      lists[g[i * 3]!]!.push(i);
      if (g[i * 3 + 1] !== g[i * 3]) lists[g[i * 3 + 1]!]!.push(i);
    }
    r = lists.map((l) => Int32Array.from(l));
    readersCache.set(c, r);
  }
  return r;
}

/** Most passes of the power-up settle, and the step limit after power-up (plus gate count). */
const POWER_UP_PASSES = 64;
const EXTRA_STEPS = 64;

export interface SettleResult {
  /** True if the circuit stopped changing. False: it oscillates; the values are a snapshot. */
  stable: boolean;
  /** Unit-delay steps it took. */
  steps: number;
}

/** Sets the input bits; returns the signals that changed. */
function setInputs(c: CompiledCircuit, values: Uint8Array, inputs: PinValues): number[] {
  const changed: number[] = [];
  for (const pin of c.inputs) {
    const v = inputs[pin.name];
    if (v === undefined) throw new EvaluationError(`Missing value for input "${pin.name}".`);
    if (!Number.isInteger(v) || v < 0 || v >= 2 ** pin.width)
      throw new EvaluationError(`Value ${v} does not fit input "${pin.name}" (${pin.width} bit).`);
    for (let i = 0; i < pin.width; i++) {
      const s = pin.bits[i]!;
      const b = Math.floor(v / 2 ** i) % 2;
      if (values[s] !== b) {
        values[s] = b;
        changed.push(s);
      }
    }
  }
  return changed;
}

/** The state at power-up with these inputs: all signals 0, then the gates settle one at a time. */
export function powerUp(
  c: CompiledCircuit,
  inputs: PinValues,
): { values: Uint8Array } & SettleResult {
  const values = new Uint8Array(c.signalCount);
  values[SIGNAL_ONE] = 1;
  setInputs(c, values, inputs);
  const g = c.gates;
  for (let pass = 1; pass <= POWER_UP_PASSES; pass++) {
    let changed = false;
    for (let i = 0; i < g.length; i += 3) {
      const v = values[g[i]!]! & values[g[i + 1]!]! ? 0 : 1;
      if (values[g[i + 2]!] !== v) {
        values[g[i + 2]!] = v;
        changed = true;
      }
    }
    if (!changed) return { values, stable: true, steps: pass };
  }
  return { values, stable: false, steps: POWER_UP_PASSES };
}

/**
 * Applies new inputs to a state and lets it settle with unit gate delay. Changes `values` in
 * place.
 */
export function settle(c: CompiledCircuit, values: Uint8Array, inputs: PinValues): SettleResult {
  const readers = readersOf(c);
  const g = c.gates;
  // The marks are all 0 between calls: each gate's mark is cleared when it is evaluated.
  const mark = scratchOf(c);
  let dirty: number[] = [];
  const touch = (signal: number) => {
    for (const r of readers[signal]!) {
      if (!mark[r]) {
        mark[r] = 1;
        dirty.push(r);
      }
    }
  };
  for (const s of setInputs(c, values, inputs)) touch(s);
  const limit = c.gateCount + EXTRA_STEPS;
  const changed: number[] = [];
  for (let step = 0; step < limit; step++) {
    if (dirty.length === 0) return { stable: true, steps: step };
    // Every dirty gate reads the old values; then all outputs change at once. Each signal has
    // one driver, so the order of the gates in one step does not change the result.
    changed.length = 0;
    for (const i of dirty) {
      mark[i] = 0;
      const v = values[g[i * 3]!]! & values[g[i * 3 + 1]!]! ? 0 : 1;
      if (values[g[i * 3 + 2]!] !== v) changed.push(g[i * 3 + 2]!);
    }
    dirty = [];
    for (const s of changed) values[s] = values[s]! ^ 1;
    for (const s of changed) touch(s);
  }
  for (const i of dirty) mark[i] = 0;
  return { stable: dirty.length === 0, steps: limit };
}

const scratchCache = new WeakMap<CompiledCircuit, Uint8Array>();
function scratchOf(c: CompiledCircuit): Uint8Array {
  let m = scratchCache.get(c);
  if (!m) scratchCache.set(c, (m = new Uint8Array(c.gates.length / 3)));
  return m;
}

/** Output values of a state, by pin name. */
export function outputsOf(c: CompiledCircuit, values: Uint8Array): PinValues {
  const out: PinValues = {};
  for (const pin of c.outputs) out[pin.name] = readBits(values, pin.bits);
  return out;
}
