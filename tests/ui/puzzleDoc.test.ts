import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { chipLibrary, packChip } from '../../src/core/chips.ts';
import { compile, grade } from '../../src/engine/index.ts';
import { restoreLayout, specOf } from '../../src/ui/game/PuzzleScreen.tsx';
import {
  addChip,
  addPart,
  connect,
  labelProblem,
  puzzleDoc,
  removeElements,
  stripView,
  toNetlist,
} from '../../src/ui/workbench/doc.ts';
import { buildContent, loadContent } from '../../scripts/lib/content.ts';

const content = loadContent(fileURLToPath(new URL('../../content', import.meta.url)));
const bundle = buildContent(content).bundle;
const puzzle = (id: string) => bundle.puzzles.find((p) => p.id === id)!;
const notChip = packChip('NOT', 'L01-not', content.netlists['solutions/L01-not.json']!);
const orChip = packChip('OR', 'L01-or', content.netlists['solutions/L01-or.json']!);

describe('puzzle canvas', () => {
  it('starts with the puzzle pins, locked', () => {
    const d = puzzleDoc(specOf(puzzle('L01-and'))!.pins);
    expect(d.nodes.map((n) => [n.id, n.data.kind, n.data.label, n.data.locked])).toEqual([
      ['in1', 'IN', 'A', true],
      ['in2', 'IN', 'B', true],
      ['out1', 'OUT', 'OUT', true],
    ]);
    expect(removeElements(d, ['in1', 'out1'], []).nodes).toHaveLength(3);
    expect(labelProblem(d, 'in1', 'X')).toMatch(/keep their names/);
  });

  it('builds AND with the NOT chip and passes the puzzle', () => {
    const spec = specOf(puzzle('L01-and'))!;
    let d = puzzleDoc(spec.pins);
    d = addPart(d, 'NAND', { x: 200, y: 40 }).doc;
    d = addChip(d, notChip, { x: 300, y: 40 }).doc;
    expect(d.nodes.at(-1)!.id).toBe('c1');
    d = connect(d, { source: 'in1', sourceHandle: 'out', target: 'n1', targetHandle: 'a' });
    d = connect(d, { source: 'in2', sourceHandle: 'out', target: 'n1', targetHandle: 'b' });
    d = connect(d, { source: 'n1', sourceHandle: 'out', target: 'c1', targetHandle: 'A' });
    d = connect(d, { source: 'c1', sourceHandle: 'OUT', target: 'out1', targetHandle: 'in' });
    const netlist = toNetlist(d, 'L01-and', chipLibrary({ NOT: notChip, OR: orChip }));
    expect(Object.keys(netlist.chips ?? {})).toEqual(['NOT']);
    const r = grade(spec, netlist, { netlists: bundle.netlists });
    expect(r.status).toBe('pass');
    expect(r.gateCount).toBe(2);
    expect(r.stars).toBe(3);
  });

  it('carries nested chips: a NOR chip brings OR and NOT', () => {
    const norChip = packChip('NOR', 'L01-nor', content.netlists['solutions/L01-nor.json']!);
    let d = puzzleDoc({
      inputs: [
        { name: 'A', width: 1 },
        { name: 'B', width: 1 },
      ],
      outputs: [{ name: 'OUT', width: 1 }],
    });
    d = addChip(d, norChip, { x: 200, y: 40 }).doc;
    d = connect(d, { source: 'in1', sourceHandle: 'out', target: 'c1', targetHandle: 'A' });
    d = connect(d, { source: 'in2', sourceHandle: 'out', target: 'c1', targetHandle: 'B' });
    d = connect(d, { source: 'c1', sourceHandle: 'OUT', target: 'out1', targetHandle: 'in' });
    const netlist = toNetlist(d, 'x', chipLibrary({ NOR: norChip }));
    expect(Object.keys(netlist.chips ?? {})).toEqual(['NOR', 'NOT', 'OR']);
    const c = compile(netlist);
    expect(c.ok && c.circuit.gateCount).toBe(4);
  });

  it('restores a saved layout only if it still has every puzzle pin', () => {
    const fresh = puzzleDoc(specOf(puzzle('L01-not'))!.pins);
    const saved = stripView(addPart(fresh, 'NAND', { x: 200, y: 40 }).doc);
    expect(restoreLayout(JSON.parse(JSON.stringify(saved)), fresh)).toEqual(saved);
    expect(restoreLayout({ nodes: [], edges: [] }, fresh)).toBeNull();
    expect(restoreLayout('junk', fresh)).toBeNull();
  });
});
