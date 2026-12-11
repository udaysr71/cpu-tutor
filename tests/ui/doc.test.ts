import { describe, expect, it } from 'vitest';
import { grade, runExhaustive, compile, expectedFromAssignments } from '../../src/engine/index.ts';
import {
  addPart,
  benchmarkDoc,
  connect,
  connectProblem,
  EMPTY_DOC,
  freeSpot,
  labelProblem,
  nextLabel,
  quickWire,
  removeElements,
  repeatForBits,
  sandboxSpec,
  toNetlist,
  type Doc,
} from '../../src/ui/workbench/doc.ts';
import { circuitChanged } from '../../src/ui/workbench/useSimulation.ts';

/** Builds NAND(A, B) → OUT. */
function nandDoc(): Doc {
  let d = EMPTY_DOC;
  d = addPart(d, 'IN', { x: 0, y: 0 }).doc;
  d = addPart(d, 'IN', { x: 0, y: 100 }).doc;
  d = addPart(d, 'NAND', { x: 200, y: 50 }).doc;
  d = addPart(d, 'OUT', { x: 400, y: 50 }).doc;
  d = connect(d, { source: 'in1', sourceHandle: 'out', target: 'n1', targetHandle: 'a' });
  d = connect(d, { source: 'in2', sourceHandle: 'out', target: 'n1', targetHandle: 'b' });
  d = connect(d, { source: 'n1', sourceHandle: 'out', target: 'out1', targetHandle: 'in' });
  return d;
}

describe('workbench document', () => {
  it('names parts and pins in order', () => {
    const d = nandDoc();
    expect(d.nodes.map((n) => n.id)).toEqual(['in1', 'in2', 'n1', 'out1']);
    expect(d.nodes.map((n) => n.data.label ?? null)).toEqual(['A', 'B', null, 'OUT']);
    expect(nextLabel(d, 'IN')).toBe('C');
    expect(nextLabel(d, 'OUT')).toBe('OUT2');
  });

  it('converts to a netlist the engine grades', () => {
    const netlist = toNetlist(nandDoc());
    expect(netlist.inputs).toEqual([
      { name: 'A', width: 1 },
      { name: 'B', width: 1 },
    ]);
    expect(netlist.wires).toEqual([
      { from: 'A', to: 'n1.a' },
      { from: 'B', to: 'n1.b' },
      { from: 'n1.out', to: 'OUT' },
    ]);
    const c = compile(netlist);
    expect(
      c.ok && runExhaustive(c.circuit, expectedFromAssignments('OUT = NAND(A,B)')).passed,
    ).toBe(true);
  });

  it('grades with the sandbox spec', () => {
    const d = nandDoc();
    expect(grade(sandboxSpec(d, 'OUT = A NAND B'), toNetlist(d), { netlists: {} }).status).toBe(
      'pass',
    );
    expect(grade(sandboxSpec(d, 'OUT = A NOR B'), toNetlist(d), { netlists: {} }).status).toBe(
      'fail',
    );
  });

  it('refuses wires between different widths, output to output, or to itself', () => {
    let d = nandDoc();
    d = addPart(d, 'NAND', { x: 0, y: 300 }, { width: 8 }).doc;
    expect(
      connectProblem(d, { source: 'in1', sourceHandle: 'out', target: 'n2', targetHandle: 'a' }),
    ).toMatch(/Widths differ/);
    expect(
      connectProblem(d, { source: 'in1', sourceHandle: 'out', target: 'n1', targetHandle: 'out' }),
    ).toMatch(/output pin to an input/);
    expect(
      connectProblem(d, { source: 'n1', sourceHandle: 'out', target: 'n1', targetHandle: 'a' }),
    ).toMatch(/itself/);
    expect(
      connect(d, { source: 'in1', sourceHandle: 'out', target: 'n2', targetHandle: 'a' }),
    ).toBe(d);
  });

  it('replaces the old wire when a new one goes into the same input', () => {
    const d = connect(nandDoc(), {
      source: 'in1',
      sourceHandle: 'out',
      target: 'n1',
      targetHandle: 'b',
    });
    expect(
      d.edges.filter((e) => e.target === 'n1' && e.targetHandle === 'b').map((e) => e.source),
    ).toEqual(['in1']);
    expect(d.edges).toHaveLength(3);
  });

  it('deletes a part with its wires', () => {
    const d = removeElements(nandDoc(), ['n1'], []);
    expect(d.nodes.map((n) => n.id)).toEqual(['in1', 'in2', 'out1']);
    expect(d.edges).toEqual([]);
  });

  it('quick-wires two parts from left to right', () => {
    let d = EMPTY_DOC;
    d = addPart(d, 'NAND', { x: 300, y: 0 }).doc;
    d = addPart(d, 'IN', { x: 0, y: 0 }).doc;
    d = quickWire(d, 'n1', 'in1');
    expect(d.edges).toEqual([
      { id: 'w1', source: 'in1', sourceHandle: 'out', target: 'n1', targetHandle: 'a' },
    ]);
    d = quickWire(d, 'n1', 'in1');
    expect(d.edges.map((e) => e.targetHandle)).toEqual(['a', 'b']);
  });

  it('checks pin names', () => {
    const d = nandDoc();
    expect(labelProblem(d, 'in1', 'X')).toBeNull();
    expect(labelProblem(d, 'in1', 'B')).toMatch(/used/);
    expect(labelProblem(d, 'in1', '1x')).toMatch(/letters/);
  });

  it('finds the nearest free spot to a taken one', () => {
    // Inputs at y 0 and 100 fill the column from 0 to 180; 80 above is nearer than 180 below.
    expect(freeSpot(nandDoc(), { x: 0, y: 0 })).toEqual({ x: 0, y: -80 });
    // Every result is free: placing parts there one after another never stacks them.
    let d = nandDoc();
    for (let i = 0; i < 12; i++) {
      const at = freeSpot(d, { x: 200, y: 50 });
      expect(Math.hypot(at.x - 200, at.y - 50)).toBeLessThan(400);
      d = addPart(d, 'NAND', at).doc;
    }
    const boxes = d.nodes.map((n) => n.position);
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        expect(Math.abs(a.x - b.x) >= 100 || Math.abs(a.y - b.y) >= 80).toBe(true);
    expect(freeSpot(nandDoc(), { x: 600, y: 0 })).toEqual({ x: 600, y: 0 });
  });

  it('splits and merges buses', () => {
    let d = EMPTY_DOC;
    d = addPart(d, 'IN', { x: 0, y: 0 }, { width: 4 }).doc;
    d = addPart(d, 'SPLIT', { x: 100, y: 0 }, { width: 4 }).doc;
    d = addPart(d, 'OUT', { x: 200, y: 0 }).doc;
    d = connect(d, { source: 'in1', sourceHandle: 'out', target: 's1', targetHandle: 'in' });
    d = connect(d, { source: 's1', sourceHandle: 'o2', target: 'out1', targetHandle: 'in' });
    const c = compile(toNetlist(d));
    expect(c.ok).toBe(true);
  });

  it('builds the benchmark circuit with the requested gate count', () => {
    const c = compile(toNetlist(benchmarkDoc(500)));
    expect(c.ok && c.circuit.gateCount).toBe(500);
  });
});

describe('live helpers', () => {
  it('treats a move as a layout change, not a circuit change', () => {
    const d = nandDoc();
    const moved: Doc = {
      ...d,
      nodes: d.nodes.map((n) => (n.id === 'n1' ? { ...n, position: { x: 1, y: 1 } } : n)),
    };
    expect(circuitChanged(d, moved)).toBe(false);
    expect(circuitChanged(d, removeElements(d, [], ['w1']))).toBe(true);
    expect(circuitChanged(null, d)).toBe(true);
  });
});

describe('repeat for all bits', () => {
  it('copies a bit-0 part for bits 1 to 3: bus bits move, shared inputs stay', () => {
    let d = EMPTY_DOC;
    d = addPart(d, 'IN', { x: 0, y: 0 }, { width: 4 }).doc; // in1 = A (4 bits)
    d = addPart(d, 'IN', { x: 0, y: 200 }).doc; // in2 = B (1 bit, shared)
    d = addPart(d, 'SPLIT', { x: 100, y: 0 }, { width: 4 }).doc; // s1
    d = addPart(d, 'NAND', { x: 200, y: 0 }).doc; // n1
    d = addPart(d, 'MERGE', { x: 300, y: 0 }, { width: 4 }).doc; // m1
    d = addPart(d, 'OUT', { x: 400, y: 0 }, { width: 4 }).doc; // out1
    const w = (source: string, sh: string, target: string, th: string) =>
      (d = connect(d, { source, sourceHandle: sh, target, targetHandle: th }));
    w('in1', 'out', 's1', 'in');
    w('s1', 'o0', 'n1', 'a');
    w('in2', 'out', 'n1', 'b');
    w('n1', 'out', 'm1', 'i0');
    w('m1', 'out', 'out1', 'in');
    expect(repeatForBits(d, 'in2')).toHaveProperty('problem');
    const r = repeatForBits(d, 'n1');
    if ('problem' in r) throw new Error(r.problem);
    expect(r.ids).toEqual(['n2', 'n3', 'n4']);
    const from = (t: string, h: string) => {
      const e = r.doc.edges.find((x) => x.target === t && x.targetHandle === h)!;
      return `${e.source}.${e.sourceHandle}`;
    };
    expect(from('n3', 'a')).toBe('s1.o2');
    expect(from('n3', 'b')).toBe('in2.out');
    expect(from('m1', 'i3')).toBe('n4.out');
    // The repeated circuit is a valid netlist.
    const c = compile(toNetlist(r.doc, 'x'));
    expect(c.ok).toBe(true);
    // Nothing more to repeat once the last bit is used.
    expect(repeatForBits(r.doc, 'n4')).toHaveProperty('problem');
  });
});
