/**
 * The critical path of a compiled circuit: the longest chain of NAND gates from an input (or a
 * constant) to an output. Its length is the circuit's depth, the "delay" that stars measure.
 * A pure function: ties go to the first output in pin order and to input a of a gate.
 */
import type { CompiledCircuit } from './compile.ts';

export interface CriticalPath {
  /** Number of NANDs on the path (equals CompiledCircuit.depth). */
  depth: number;
  /** Hierarchical gate paths on the path, from the input side to the output ("n1", "or1/n2[0]"). */
  gates: string[];
  /** The circuit input pin where the path starts, or null if it starts at a constant. */
  input: string | null;
  /** The output pin where the path ends, or null for a circuit with no gate on any output. */
  output: string | null;
}

export function criticalPath(c: CompiledCircuit): CriticalPath {
  const depthOf = new Int32Array(c.signalCount);
  /** Index (in c.gates order) of the gate that drives each signal, or -1. */
  const driver = new Int32Array(c.signalCount).fill(-1);
  const n = c.gates.length / 3;
  for (let i = 0; i < n; i++) {
    const a = c.gates[i * 3]!;
    const b = c.gates[i * 3 + 1]!;
    const out = c.gates[i * 3 + 2]!;
    depthOf[out] = 1 + Math.max(depthOf[a]!, depthOf[b]!);
    driver[out] = i;
  }
  let end = -1;
  let output: string | null = null;
  for (const p of c.outputs)
    for (const bit of p.bits)
      if (end === -1 || depthOf[bit]! > depthOf[end]!) {
        end = bit;
        output = p.name;
      }
  if (end === -1 || depthOf[end] === 0) return { depth: 0, gates: [], input: null, output: null };

  const gates: string[] = [];
  let s = end;
  while (driver[s] !== -1) {
    const i = driver[s]!;
    gates.push(c.gatePaths[i]!);
    const a = c.gates[i * 3]!;
    const b = c.gates[i * 3 + 1]!;
    s = depthOf[a]! >= depthOf[b]! ? a : b;
  }
  gates.reverse();
  const input = c.inputs.find((p) => p.bits.includes(s))?.name ?? null;
  return { depth: depthOf[end]!, gates, input, output };
}
