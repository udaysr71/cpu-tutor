import { describe, expect, it } from 'vitest';
import { compile, evaluate, type Netlist, type NetlistErrorCode } from '../../src/engine/index.ts';
import { bit, compileOk, loadFixture, net } from '../helpers.ts';

function errorCodes(netlist: Netlist): NetlistErrorCode[] {
  const r = compile(netlist);
  return r.ok ? [] : r.errors.map((e) => e.code);
}

const notChip = loadFixture('nor').chips!['NOT']!;

describe('structure checks', () => {
  it('rejects the wrong format or version', () => {
    expect(errorCodes({ ...loadFixture('not'), version: 2 } as unknown as Netlist)).toEqual([
      'bad-format',
    ]);
  });

  it('reports an input with no wire', () => {
    const n = net({
      inputs: [bit('A')],
      outputs: [bit('OUT')],
      parts: [{ id: 'n1', type: 'NAND' }],
      wires: [
        { from: 'A', to: 'n1.a' },
        { from: 'n1.out', to: 'OUT' },
      ],
    });
    const r = compile(n);
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(r.errors).toEqual([
        expect.objectContaining({ code: 'unconnected-input', refs: ['n1.b'] }),
      ]);
  });

  it('reports an output pin with no wire', () => {
    expect(
      errorCodes(net({ inputs: [bit('A')], outputs: [bit('OUT')], parts: [], wires: [] })),
    ).toEqual(['unconnected-output']);
  });

  it('reports two drivers on one input', () => {
    const n = net({
      inputs: [bit('A'), bit('B')],
      outputs: [bit('OUT')],
      parts: [],
      wires: [
        { from: 'A', to: 'OUT' },
        { from: 'B', to: 'OUT' },
      ],
    });
    expect(errorCodes(n)).toEqual(['multiple-drivers']);
  });

  it('reports unknown endpoints, wrong direction and width mismatch', () => {
    const n = net({
      inputs: [bit('A'), { name: 'BUS', width: 4 }],
      outputs: [bit('OUT'), bit('OUT2')],
      parts: [{ id: 'n1', type: 'NAND' }],
      wires: [
        { from: 'A', to: 'n1.a' },
        { from: 'A', to: 'n1.b' },
        { from: 'n1.zzz', to: 'OUT' },
        { from: 'n1.a', to: 'OUT' },
        { from: 'BUS', to: 'OUT2' },
      ],
    });
    expect(errorCodes(n)).toEqual([
      'bad-endpoint',
      'wrong-direction',
      'width-mismatch',
      'unconnected-output',
      'unconnected-output',
    ]);
  });

  it('reports bad names, duplicate ids, unknown types, bad widths and bad constants', () => {
    const n = net({
      inputs: [bit('A'), bit('A')],
      outputs: [bit('bad.name')],
      parts: [
        { id: 'A', type: 'NAND' },
        { id: 'k', type: 'CONST', value: 2 },
        { id: 'w', type: 'NAND', width: 33 },
        { id: 's', type: 'SPLIT', width: 1 },
        { id: 'x', type: 'XNOR' } as never,
        { id: 'c', type: 'CHIP', chip: 'Missing' },
      ],
      wires: [],
    });
    expect(errorCodes(n)).toEqual([
      'duplicate-name',
      'bad-name',
      'duplicate-name',
      'bad-const',
      'bad-width',
      'bad-width',
      'unknown-part-type',
      'unknown-chip',
    ]);
  });

  it('reports a chip that contains itself', () => {
    const loopChip = {
      inputs: [bit('I')],
      outputs: [bit('O')],
      parts: [{ id: 'self', type: 'CHIP' as const, chip: 'Loop' }],
      wires: [
        { from: 'I', to: 'self.I' },
        { from: 'self.O', to: 'O' },
      ],
    };
    const n = net({
      inputs: [bit('A')],
      outputs: [bit('OUT')],
      parts: [{ id: 'l', type: 'CHIP', chip: 'Loop' }],
      wires: [
        { from: 'A', to: 'l.I' },
        { from: 'l.O', to: 'OUT' },
      ],
      chips: { Loop: loopChip },
    });
    expect(errorCodes(n)).toEqual(['recursive-chip']);
  });
});

describe('loop detection', () => {
  it('reports a NAND whose output feeds its own input, and only the loop gates', () => {
    const n = net({
      inputs: [bit('A')],
      outputs: [bit('OUT')],
      parts: [
        { id: 'n1', type: 'NAND' },
        { id: 'n2', type: 'NAND' },
        { id: 'after', type: 'NAND' },
      ],
      wires: [
        { from: 'A', to: 'n1.a' },
        { from: 'n2.out', to: 'n1.b' },
        { from: 'n1.out', to: 'n2.a' },
        { from: 'A', to: 'n2.b' },
        { from: 'n2.out', to: 'after.a' },
        { from: 'A', to: 'after.b' },
        { from: 'after.out', to: 'OUT' },
      ],
    });
    const r = compile(n);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors).toHaveLength(1);
      expect(r.errors[0]).toMatchObject({ code: 'combinational-loop', refs: ['n1', 'n2'] });
    }
  });

  it('names gates inside chips by their path', () => {
    const n = net({
      inputs: [],
      outputs: [bit('OUT')],
      parts: [{ id: 'inv', type: 'CHIP', chip: 'NOT' }],
      wires: [
        { from: 'inv.OUT', to: 'inv.IN' },
        { from: 'inv.OUT', to: 'OUT' },
      ],
      chips: { NOT: notChip },
    });
    const r = compile(n);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatchObject({ code: 'combinational-loop', refs: ['inv/n'] });
  });

  it('reports a loop made only of wires through a SPLIT and MERGE', () => {
    const n = net({
      inputs: [],
      outputs: [{ name: 'OUT', width: 2 }],
      parts: [
        { id: 's', type: 'SPLIT', width: 2 },
        { id: 'm', type: 'MERGE', width: 2 },
      ],
      wires: [
        { from: 'm.out', to: 's.in' },
        { from: 's.o0', to: 'm.i0' },
        { from: 's.o1', to: 'm.i1' },
        { from: 'm.out', to: 'OUT' },
      ],
    });
    expect(errorCodes(n)).toEqual(['combinational-loop']);
  });
});

describe('buses, constants and chips', () => {
  it('evaluates a bitwise 8-bit NAND, and counts 8 gates at depth 1', () => {
    const n = net({
      inputs: [
        { name: 'X', width: 8 },
        { name: 'Y', width: 8 },
      ],
      outputs: [{ name: 'Z', width: 8 }],
      parts: [{ id: 'n', type: 'NAND', width: 8 }],
      wires: [
        { from: 'X', to: 'n.a' },
        { from: 'Y', to: 'n.b' },
        { from: 'n.out', to: 'Z' },
      ],
    });
    const c = compileOk(n);
    expect(c.gateCount).toBe(8);
    expect(c.depth).toBe(1);
    expect(evaluate(c, { X: 0b1100_1010, Y: 0b1010_0110 })).toEqual({ Z: 0b0111_1101 });
  });

  it('works at the full 32-bit width', () => {
    const n = net({
      inputs: [{ name: 'X', width: 32 }],
      outputs: [{ name: 'Z', width: 32 }],
      parts: [{ id: 'n', type: 'NAND', width: 32 }],
      wires: [
        { from: 'X', to: 'n.a' },
        { from: 'X', to: 'n.b' },
        { from: 'n.out', to: 'Z' },
      ],
    });
    expect(evaluate(compileOk(n), { X: 0 })).toEqual({ Z: 0xffff_ffff });
    expect(evaluate(compileOk(n), { X: 0xffff_ffff })).toEqual({ Z: 0 });
  });

  it('splits a bus and merges it back in reverse bit order', () => {
    const n = net({
      inputs: [{ name: 'X', width: 4 }],
      outputs: [{ name: 'R', width: 4 }, bit('LOW')],
      parts: [
        { id: 's', type: 'SPLIT', width: 4 },
        { id: 'm', type: 'MERGE', width: 4 },
      ],
      wires: [
        { from: 'X', to: 's.in' },
        { from: 's.o0', to: 'm.i3' },
        { from: 's.o1', to: 'm.i2' },
        { from: 's.o2', to: 'm.i1' },
        { from: 's.o3', to: 'm.i0' },
        { from: 'm.out', to: 'R' },
        { from: 's.o0', to: 'LOW' },
      ],
    });
    const c = compileOk(n);
    expect(c.gateCount).toBe(0);
    expect(c.depth).toBe(0);
    expect(evaluate(c, { X: 0b0001 })).toEqual({ R: 0b1000, LOW: 1 });
    expect(evaluate(c, { X: 0b0110 })).toEqual({ R: 0b0110, LOW: 0 });
  });

  it('drives outputs from multi-bit constants', () => {
    const n = net({
      inputs: [],
      outputs: [{ name: 'K', width: 8 }, bit('ONE')],
      parts: [
        { id: 'k', type: 'CONST', width: 8, value: 0xa5 },
        { id: 'one', type: 'CONST', value: 1 },
      ],
      wires: [
        { from: 'k.out', to: 'K' },
        { from: 'one.out', to: 'ONE' },
      ],
    });
    expect(evaluate(compileOk(n), {})).toEqual({ K: 0xa5, ONE: 1 });
  });

  it('counts gates in nested chips recursively', () => {
    // NOR = OR chip (which holds two NOT chips) + NOT chip: 1 + 1 + 1 + 1 NANDs.
    const c = compileOk(loadFixture('nor'));
    expect(c.gateCount).toBe(4);
    expect([...c.gatePaths].sort()).toEqual(['inv/n', 'or1/n', 'or1/na/n', 'or1/nb/n']);
  });

  it('counts unused gates but leaves them out of the depth', () => {
    const n = loadFixture('not');
    n.parts.push({ id: 'spare', type: 'NAND' });
    n.wires.push({ from: 'A', to: 'spare.a' }, { from: 'A', to: 'spare.b' });
    const c = compileOk(n);
    expect(c.gateCount).toBe(2);
    expect(c.depth).toBe(1);
  });
});

describe('evaluate input checks', () => {
  it('throws for a missing input or a value that does not fit', () => {
    const c = compileOk(loadFixture('and'));
    expect(() => evaluate(c, { A: 1 })).toThrow(/Missing value for input "B"/);
    expect(() => evaluate(c, { A: 2, B: 0 })).toThrow(/does not fit/);
  });
});
