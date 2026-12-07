import { describe, expect, it } from 'vitest';
import {
  compile,
  lintNetlist,
  LiveSimulator,
  topRef,
  type Netlist,
} from '../../src/engine/index.ts';

const net = (parts: Netlist['parts'], wires: Netlist['wires'], ins = ['A', 'B']): Netlist => ({
  format: 'cpu-tutor/netlist',
  version: 1,
  name: 'x',
  inputs: ins.map((name) => ({ name, width: 1 })),
  outputs: [{ name: 'OUT', width: 1 }],
  parts,
  wires,
});
const lint = (n: Netlist) => {
  const r = compile(n, { allowUnconnected: true });
  return lintNetlist(n, r.ok ? r.circuit.warnings : r.errors);
};

describe('lint', () => {
  it('finds the top-level part of a reference', () => {
    expect(topRef('n1.a')).toBe('n1');
    expect(topRef('or1/n2[0]')).toBe('or1');
    expect(topRef('A')).toBe('A');
    expect(topRef('A[3]')).toBe('A');
  });

  it('a correct circuit has no issues', () => {
    const n = net(
      [{ id: 'n1', type: 'NAND' }],
      [
        { from: 'A', to: 'n1.a' },
        { from: 'B', to: 'n1.b' },
        { from: 'n1.out', to: 'OUT' },
      ],
    );
    expect(lint(n)).toEqual([]);
  });

  it('lists floating inputs, unused parts and inputs, and a free output, in order', () => {
    const n = net(
      [
        { id: 'n1', type: 'NAND' },
        { id: 'n2', type: 'NAND' },
      ],
      [{ from: 'A', to: 'n1.a' }],
    );
    expect(lint(n)).toEqual([
      { code: 'unconnected-input', refs: ['n1', 'n2'] },
      { code: 'unconnected-output', refs: ['OUT'] },
      { code: 'unused-part', refs: ['n1', 'n2'] },
      { code: 'unused-input', refs: ['B'] },
    ]);
  });

  it('names the gates of a loop and two drivers of one pin', () => {
    const loop = net(
      [
        { id: 'n1', type: 'NAND' },
        { id: 'n2', type: 'NAND' },
      ],
      [
        { from: 'A', to: 'n1.a' },
        { from: 'n2.out', to: 'n1.b' },
        { from: 'n1.out', to: 'n2.a' },
        { from: 'B', to: 'n2.b' },
        { from: 'n2.out', to: 'OUT' },
      ],
    );
    expect(lint(loop)).toEqual([{ code: 'combinational-loop', refs: ['n1', 'n2'] }]);
    const two = net(
      [{ id: 'n1', type: 'NAND' }],
      [
        { from: 'A', to: 'n1.a' },
        { from: 'B', to: 'n1.a' },
        { from: 'B', to: 'n1.b' },
        { from: 'n1.out', to: 'OUT' },
      ],
    );
    expect(lint(two)[0]).toEqual({ code: 'multiple-drivers', refs: ['n1'] });
  });

  it('comes with each live result, also when the circuit does not compile', () => {
    const sim = new LiveSimulator();
    const r = sim.run(net([], [], ['A']), { A: 1 });
    expect(r.lint.map((i) => i.code)).toEqual(['unconnected-output', 'unused-input']);
  });
});
