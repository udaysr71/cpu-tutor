import { describe, expect, it } from 'vitest';
import {
  CODE_PREFIX,
  codeDoc,
  CodeError,
  copySelection,
  pasteClip,
  readCode,
  shareCode,
} from '../../src/ui/workbench/clip.ts';
import {
  addPart,
  connect,
  EMPTY_DOC,
  offersPart,
  puzzleDoc,
  stripView,
  type Doc,
} from '../../src/ui/workbench/doc.ts';

/** A puzzle canvas (A → NOT → OUT) with the NAND selected. */
function notDoc(): Doc {
  let d = puzzleDoc({ inputs: [{ name: 'A', width: 1 }], outputs: [{ name: 'OUT', width: 1 }] });
  d = addPart(d, 'NAND', { x: 200, y: 40 }).doc;
  for (const h of ['a', 'b'])
    d = connect(d, { source: 'in1', sourceHandle: 'out', target: 'n1', targetHandle: h });
  d = connect(d, { source: 'n1', sourceHandle: 'out', target: 'out1', targetHandle: 'in' });
  return { ...d, nodes: d.nodes.map((n) => ({ ...n, selected: true })) };
}
const any = () => true;

describe('copy and paste', () => {
  it('copies the selected parts without puzzle pins, and only the wires inside', () => {
    const clip = copySelection(notDoc(), false)!;
    expect(clip.nodes.map((n) => n.id)).toEqual(['n1']);
    expect(clip.edges).toEqual([]);
    expect(copySelection(EMPTY_DOC, true)).toBeNull();
  });

  it('pastes with new ids at the pointer, selected, with the inner wires', () => {
    let d = EMPTY_DOC;
    d = addPart(d, 'NAND', { x: 0, y: 0 }).doc;
    d = addPart(d, 'NAND', { x: 140, y: 0 }).doc;
    d = connect(d, { source: 'n1', sourceHandle: 'out', target: 'n2', targetHandle: 'a' });
    d = { ...d, nodes: d.nodes.map((n) => ({ ...n, selected: true })) };
    const clip = copySelection(d, true)!;
    const r = pasteClip(d, clip, { x: 405, y: 198 }, any);
    expect(r.problem).toBeNull();
    expect(r.ids).toEqual(['n3', 'n4']);
    const pasted = r.doc.nodes.filter((n) => r.ids.includes(n.id));
    expect(pasted.map((n) => n.position)).toEqual([
      { x: 400, y: 200 },
      { x: 540, y: 200 },
    ]);
    expect(r.doc.nodes.filter((n) => n.selected).map((n) => n.id)).toEqual(['n3', 'n4']);
    expect(r.doc.edges.at(-1)).toMatchObject({ id: 'w2', source: 'n3', target: 'n4' });
  });

  it('gives a pasted pin a new label and stops at a part the bin does not offer', () => {
    let d = addPart(EMPTY_DOC, 'IN', { x: 0, y: 0 }).doc;
    d = { ...d, nodes: d.nodes.map((n) => ({ ...n, selected: true })) };
    const clip = copySelection(d, true)!;
    const r = pasteClip(d, clip, { x: 0, y: 100 }, any);
    expect(r.doc.nodes.map((n) => n.data.label)).toEqual(['A', 'B']);
    const inPuzzle = pasteClip(d, clip, { x: 0, y: 100 }, (n) => offersPart(n, ['NAND'], true, []));
    expect(inPuzzle.problem).toBe('This puzzle does not allow new pins parts.');
    expect(inPuzzle.doc).toBe(d);
  });
});

describe('share codes', () => {
  it('round-trips a circuit and is the same for the same circuit', () => {
    const d = notDoc();
    const code = shareCode(d);
    expect(code.startsWith(CODE_PREFIX)).toBe(true);
    expect(shareCode(structuredClone(d))).toBe(code);
    const back = readCode(` ${code.slice(0, 20)}\n${code.slice(20)} `);
    const plain = stripView(d);
    for (const n of plain.nodes) delete n.data.locked;
    expect(back).toEqual(plain);
  });

  it('rejects broken codes with a message', () => {
    expect(() => readCode('hello')).toThrow(CodeError);
    expect(() => readCode(`${CODE_PREFIX}@@@`)).toThrow('The code is broken.');
    const bad = CODE_PREFIX + btoa(JSON.stringify({ nodes: [{ id: 'x' }], edges: [] }));
    expect(() => readCode(bad)).toThrow('The code does not hold a valid circuit.');
  });

  it('loads a code into a puzzle only when its pins match; the pins stay locked', () => {
    const d = notDoc();
    const code = readCode(shareCode(d));
    const r = codeDoc(
      code,
      puzzleDoc({ inputs: [{ name: 'A', width: 1 }], outputs: [{ name: 'OUT', width: 1 }] }),
      any,
    );
    expect('doc' in r && r.doc.nodes.filter((n) => n.data.locked).length).toBe(2);
    const other = puzzleDoc({
      inputs: [{ name: 'B', width: 1 }],
      outputs: [{ name: 'OUT', width: 1 }],
    });
    expect(codeDoc(code, other, any)).toEqual({
      problem: 'The pins of this circuit are not the pins of this puzzle.',
    });
    expect(codeDoc(code, d, (n) => n.data.kind !== 'NAND')).toEqual({
      problem: 'The circuit uses NAND parts, which this puzzle does not allow.',
    });
  });
});
