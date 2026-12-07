/**
 * Combinational evaluation of a compiled circuit.
 * The gates are already in topological order, so one pass gives every signal its value.
 */
import { SIGNAL_ONE, type CompiledCircuit } from './compile.ts';

/** Pin values by pin name. A pin of width w holds an unsigned number below 2^w. */
export type PinValues = Record<string, number>;

export class EvaluationError extends Error {
  override name = 'EvaluationError';
}

/** Sets the input pins, runs all gates and returns every signal value (0 or 1). */
export function evaluateSignals(circuit: CompiledCircuit, inputs: PinValues): Uint8Array {
  const values = new Uint8Array(circuit.signalCount);
  values[SIGNAL_ONE] = 1;
  for (const pin of circuit.inputs) {
    const v = inputs[pin.name];
    if (v === undefined) throw new EvaluationError(`Missing value for input "${pin.name}".`);
    if (!Number.isInteger(v) || v < 0 || v >= 2 ** pin.width) {
      throw new EvaluationError(`Value ${v} does not fit input "${pin.name}" (${pin.width} bit).`);
    }
    for (let i = 0; i < pin.width; i++) values[pin.bits[i]!] = (v >>> i) & 1;
  }
  const g = circuit.gates;
  for (let i = 0; i < g.length; i += 3) {
    values[g[i + 2]!] = values[g[i]!]! & values[g[i + 1]!]! ? 0 : 1;
  }
  return values;
}

/** Reads a pin value (low bit first) from a signal array. */
export function readBits(values: Uint8Array, bits: readonly number[]): number {
  let v = 0;
  for (let i = 0; i < bits.length; i++) v += values[bits[i]!]! * 2 ** i;
  return v;
}

/** Evaluates the circuit and returns the value of each output pin. */
export function evaluate(circuit: CompiledCircuit, inputs: PinValues): PinValues {
  const values = evaluateSignals(circuit, inputs);
  const out: PinValues = {};
  for (const pin of circuit.outputs) out[pin.name] = readBits(values, pin.bits);
  return out;
}
