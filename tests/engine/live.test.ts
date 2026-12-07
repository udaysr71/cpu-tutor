import { describe, expect, it } from 'vitest';
import { compile, LiveSimulator } from '../../src/engine/index.ts';
import { bit, loadFixture, net } from '../helpers.ts';

const halfWired = net({
  inputs: [bit('A')],
  outputs: [bit('OUT'), bit('SPARE')],
  parts: [{ id: 'n1', type: 'NAND' }],
  wires: [
    { from: 'A', to: 'n1.a' },
    { from: 'n1.out', to: 'OUT' },
  ],
});

describe('live mode', () => {
  it('grading compile still rejects unconnected pins', () => {
    const r = compile(halfWired);
    expect(r.ok).toBe(false);
  });

  it('allows unconnected pins as warnings that read 0', () => {
    const r = compile(halfWired, { allowUnconnected: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.circuit.warnings.map((w) => w.code)).toEqual([
      'unconnected-output',
      'unconnected-input',
    ]);
    const sim = new LiveSimulator();
    // n1.b reads 0, so NAND(A, 0) = 1 for both values of A.
    expect(sim.run(halfWired, { A: 0 }).values).toMatchObject({
      OUT: 1,
      SPARE: 0,
      'n1.b': 0,
      'n1.out': 1,
    });
    expect(sim.run(halfWired, { A: 1 }).values['OUT']).toBe(1);
  });

  it('still reports real errors such as loops', () => {
    const n = net({
      inputs: [],
      outputs: [bit('OUT')],
      parts: [{ id: 'n1', type: 'NAND' }],
      wires: [
        { from: 'n1.out', to: 'n1.a' },
        { from: 'n1.out', to: 'n1.b' },
        { from: 'n1.out', to: 'OUT' },
      ],
    });
    const r = new LiveSimulator().run(n, {});
    expect(r.ok).toBe(false);
    expect(r.errors[0]?.code).toBe('combinational-loop');
  });

  it('gives a value for every top-level endpoint', () => {
    const r = new LiveSimulator().run(loadFixture('xor'), { A: 1, B: 0 });
    expect(r.values).toMatchObject({ A: 1, B: 0, 'n1.out': 1, 'n2.out': 0, 'n3.out': 1, OUT: 1 });
    expect(r.gateCount).toBe(4);
    expect(r.depth).toBe(3);
  });

  it('wraps input values that are too wide instead of throwing', () => {
    expect(new LiveSimulator().run(loadFixture('not'), { A: 3 }).values['OUT']).toBe(0);
  });
});
