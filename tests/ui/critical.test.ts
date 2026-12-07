import { describe, expect, it } from 'vitest';
import { compile, criticalPath } from '../../src/engine/index.ts';
import { criticalMarks, partOfGate } from '../../src/ui/workbench/critical.ts';
import { addPart, connect, EMPTY_DOC, toNetlist, type Doc } from '../../src/ui/workbench/doc.ts';

const wire = (d: Doc, source: string, target: string, targetHandle: string) =>
  connect(d, { source, sourceHandle: 'out', target, targetHandle });

/** NOT(NAND(A, B)) → OUT, plus B → a second NAND → OUT2 (a shorter path). */
function andDoc(): Doc {
  let d = EMPTY_DOC;
  d = addPart(d, 'IN', { x: 0, y: 0 }).doc; // in1 = A
  d = addPart(d, 'IN', { x: 0, y: 100 }).doc; // in2 = B
  d = addPart(d, 'NAND', { x: 200, y: 50 }).doc; // n1
  d = addPart(d, 'NAND', { x: 400, y: 50 }).doc; // n2
  d = addPart(d, 'OUT', { x: 600, y: 50 }).doc; // out1 = OUT
  d = wire(d, 'in1', 'n1', 'a');
  d = wire(d, 'in2', 'n1', 'b');
  d = wire(d, 'n1', 'n2', 'a');
  d = wire(d, 'n1', 'n2', 'b');
  d = wire(d, 'n2', 'out1', 'in');
  return d;
}

describe('slowest path on the canvas', () => {
  it('finds the doc part of a gate path', () => {
    expect(partOfGate('n1')).toBe('n1');
    expect(partOfGate('n3[2]')).toBe('n3');
    expect(partOfGate('chip1/or1/n2[0]')).toBe('chip1');
  });

  it('marks the parts and wires from the input to the output', () => {
    const d = andDoc();
    const c = compile(toNetlist(d, 'and', {}));
    if (!c.ok) throw new Error('does not compile');
    const path = criticalPath(c.circuit);
    expect(path).toMatchObject({ depth: 2, input: 'A', output: 'OUT' });
    const marks = criticalMarks(d, path);
    expect([...marks.nodes].sort()).toEqual(['in1', 'n1', 'n2', 'out1']);
    const marked = d.edges.filter((e) => marks.edges.has(e.id));
    // in1 → n1, both n1 → n2 wires, n2 → out1; not in2 → n1.
    expect(marked.map((e) => `${e.source}>${e.target}`).sort()).toEqual([
      'in1>n1',
      'n1>n2',
      'n1>n2',
      'n2>out1',
    ]);
  });

  it('marks nothing for a path with no gates', () => {
    const marks = criticalMarks(andDoc(), { depth: 0, gates: [], input: null, output: null });
    expect(marks.nodes.size).toBe(0);
    expect(marks.edges.size).toBe(0);
  });
});
