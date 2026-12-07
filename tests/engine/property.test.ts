/**
 * Property test: random acyclic NAND circuits, built from a fixed seed, must give the same
 * outputs as a direct recursive read of the netlist. This oracle exists only in tests: it checks
 * the flattening and the topological order, and is never used for grading.
 */
import { describe, expect, it } from 'vitest';
import {
  allInputCombinations,
  evaluate,
  type Netlist,
  type Part,
  type Wire,
} from '../../src/engine/index.ts';
import { createRng, type Rng } from '../../src/core/rng.ts';
import { compileOk, net } from '../helpers.ts';

function randomCircuit(rng: Rng, inputs: number, gates: number, outputs: number): Netlist {
  const inputNames = Array.from({ length: inputs }, (_, i) => `I${i}`);
  const sources: string[] = [...inputNames];
  const parts: Part[] = [];
  const wires: Wire[] = [];
  // Add parts in a shuffled order so the file order is not the topological order.
  const ids = Array.from({ length: gates }, (_, i) => `g${i}`);
  for (let i = 0; i < gates; i++) {
    const id = ids[i]!;
    wires.push({ from: sources[rng.int(0, sources.length - 1)]!, to: `${id}.a` });
    wires.push({ from: sources[rng.int(0, sources.length - 1)]!, to: `${id}.b` });
    sources.push(`${id}.out`);
    parts.push({ id, type: 'NAND' });
  }
  for (let i = parts.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [parts[i], parts[j]] = [parts[j]!, parts[i]!];
  }
  const outputNames = Array.from({ length: outputs }, (_, i) => `O${i}`);
  for (const o of outputNames)
    wires.push({ from: sources[rng.int(inputs, sources.length - 1)]!, to: o });
  return net({
    inputs: inputNames.map((name) => ({ name, width: 1 })),
    outputs: outputNames.map((name) => ({ name, width: 1 })),
    parts,
    wires,
  });
}

function oracle(n: Netlist, inputs: Record<string, number>): Record<string, number> {
  const driver = new Map(n.wires.map((w) => [w.to, w.from]));
  const valueOf = (endpoint: string): number => {
    if (!endpoint.includes('.')) return inputs[endpoint]!;
    const id = endpoint.split('.')[0]!;
    const a = valueOf(driver.get(`${id}.a`)!);
    const b = valueOf(driver.get(`${id}.b`)!);
    return a & b ? 0 : 1;
  };
  return Object.fromEntries(n.outputs.map((o) => [o.name, valueOf(driver.get(o.name)!)]));
}

describe('engine matches a direct read of random NAND circuits', () => {
  it('agrees on every input row for 200 seeded circuits', () => {
    const rng = createRng(20261204);
    for (let k = 0; k < 200; k++) {
      const n = randomCircuit(rng, rng.int(1, 5), rng.int(1, 25), rng.int(1, 3));
      const c = compileOk(n);
      expect(c.gateCount).toBe(n.parts.length);
      for (const row of allInputCombinations(c.inputs)) {
        expect(evaluate(c, row)).toEqual(oracle(n, row));
      }
    }
  });

  it('gives the same compiled circuit every time (determinism)', () => {
    const n = randomCircuit(createRng(7), 4, 30, 2);
    const a = compileOk(n);
    const b = compileOk(structuredClone(n));
    expect(Array.from(b.gates)).toEqual(Array.from(a.gates));
    expect(b.gatePaths).toEqual(a.gatePaths);
    expect(b.depth).toBe(a.depth);
  });
});
