import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { grade } from '../../src/engine/index.ts';
import { specOf } from '../../src/ui/game/unit.ts';
import { addPart, puzzleDoc, toNetlist, type Doc } from '../../src/ui/workbench/doc.ts';
import { partRect } from '../../src/ui/workbench/layout.ts';
import { carryDoc, netlistDoc, wireAll } from '../../src/ui/workbench/startDoc.ts';
import { buildContent, loadContent } from '../../scripts/lib/content.ts';

const content = loadContent(fileURLToPath(new URL('../../content', import.meta.url)));
const bundle = buildContent(content).bundle;
const puzzle = (id: string) => bundle.puzzles.find((p) => p.id === id)!;
const ctx = { netlists: bundle.netlists };

const overlaps = (d: Doc) =>
  d.nodes.some((a, i) =>
    d.nodes.slice(i + 1).some((b) => {
      const r = partRect(a);
      const s = partRect(b);
      return r.x < s.x + s.w && s.x < r.x + r.w && r.y < s.y + s.h && s.y < r.y + r.h;
    }),
  );

describe('start circuits', () => {
  it('lays out the worked half adder in columns, with every wire, and it passes', () => {
    const p = puzzle('L05-half');
    const spec = specOf(p)!;
    const start = bundle.netlists[p.start_circuit!]!;
    const d = netlistDoc(start, spec.pins);
    expect(d.nodes.filter((n) => n.data.locked).map((n) => n.data.label)).toEqual([
      'A',
      'B',
      'S',
      'C',
    ]);
    expect(d.edges).toHaveLength(start.wires.length);
    expect(overlaps(d)).toBe(false);
    const x = d.nodes.find((n) => n.id === 'x')!;
    const a = d.nodes.find((n) => n.id === 'in1')!;
    const s = d.nodes.find((n) => n.data.label === 'S')!;
    expect(a.position.x).toBeLessThan(x.position.x);
    expect(x.position.x).toBeLessThan(s.position.x);
    const r = grade(spec, toNetlist(d, 'start', start.chips), ctx);
    expect(r.status).toBe('pass');
  });

  it('gives the faded full adder its parts and no wires, so it fails', () => {
    const p = puzzle('L05-full');
    const spec = specOf(p)!;
    const start = bundle.netlists[p.start_circuit!]!;
    const d = netlistDoc(start, spec.pins);
    expect(d.edges).toEqual([]);
    expect(d.nodes.filter((n) => n.data.kind === 'CHIP').map((n) => n.data.chip)).toEqual([
      'XOR',
      'XOR',
      'AND',
      'AND',
      'OR',
      'NOT',
    ]);
    expect(overlaps(d)).toBe(false);
    expect(grade(spec, toNetlist(d, 'start', start.chips), ctx).status).not.toBe('pass');
  });

  it('is the same for the same netlist (deterministic)', () => {
    const p = puzzle('L05-half');
    const start = bundle.netlists[p.start_circuit!]!;
    expect(netlistDoc(start, specOf(p)!.pins)).toEqual(netlistDoc(start, specOf(p)!.pins));
  });
});

describe('staged boss sections', () => {
  it('carries parts and wires over, adds new pins and drops pins the section does not have', () => {
    const boss = puzzle('L05-boss');
    const pins = (id: string) => specOf(boss.sections!.find((s) => s.id === id)!)!.pins;
    let d = puzzleDoc(pins('addsub'));
    d = addPart(d, 'NAND', { x: 200, y: 40 }).doc;
    d = {
      ...d,
      edges: [
        { id: 'w1', source: 'in3', sourceHandle: 'out', target: 'n1', targetHandle: 'a' },
        { id: 'w2', source: 'n1', sourceHandle: 'out', target: 'out2', targetHandle: 'in' },
      ],
    };
    const flags = carryDoc(d, pins('flags'));
    expect(flags.nodes.filter((n) => n.data.kind === 'OUT').map((n) => n.data.label)).toEqual([
      'OUT',
      'C',
      'V',
    ]);
    expect(flags.edges).toHaveLength(2);
    expect(flags.nodes.every((n) => n.data.kind === 'NAND' || n.data.locked)).toBe(true);
    const cmp = carryDoc(flags, pins('compare'));
    const labels = cmp.nodes.filter((n) => n.data.locked).map((n) => n.data.label);
    expect(labels).toEqual(['A', 'B', 'EQ', 'LT', 'LTS']);
    // SUB and C are gone, with their wires; the NAND stays.
    expect(cmp.edges).toEqual([]);
    expect(cmp.nodes.some((n) => n.id === 'n1')).toBe(true);
  });
});

describe('wire all (Shift+W)', () => {
  const base = () => {
    let d = puzzleDoc({ inputs: [{ name: 'A', width: 8 }], outputs: [] });
    d = addPart(d, 'SPLIT', { x: 200, y: 0 }, { width: 8 }).doc;
    d = addPart(d, 'MERGE', { x: 400, y: 0 }, { width: 4 }).doc;
    d = addPart(d, 'MERGE', { x: 400, y: 200 }, { width: 4 }).doc;
    return d;
  };

  it('wires bits 0–3 to the first merger, then bits 4–7 to the second', () => {
    let d = wireAll(base(), 's1', 'm1');
    d = wireAll(d, 'm2', 's1');
    const pairs = d.edges.map((e) => `${e.source}.${e.sourceHandle}>${e.target}.${e.targetHandle}`);
    expect(pairs).toEqual([
      's1.o0>m1.i0',
      's1.o1>m1.i1',
      's1.o2>m1.i2',
      's1.o3>m1.i3',
      's1.o4>m2.i0',
      's1.o5>m2.i1',
      's1.o6>m2.i2',
      's1.o7>m2.i3',
    ]);
    expect(wireAll(d, 's1', 'm1')).toBe(d);
  });

  it('fans a 1-bit pin out to every input of a merger', () => {
    let d = puzzleDoc({ inputs: [{ name: 'SUB', width: 1 }], outputs: [] });
    d = addPart(d, 'MERGE', { x: 300, y: 0 }, { width: 8 }).doc;
    d = wireAll(d, 'in1', 'm1');
    expect(d.edges.map((e) => e.targetHandle)).toEqual(
      Array.from({ length: 8 }, (_, i) => `i${i}`),
    );
  });
});
