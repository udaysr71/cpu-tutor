import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { netlistToText, textToNetlist } from '../../src/ui/workbench/netText.ts';
import { loadContent } from '../../scripts/lib/content.ts';

const content = loadContent(fileURLToPath(new URL('../../content', import.meta.url)));

describe('text netlist mode', () => {
  it('writes a netlist as text and reads it back unchanged', () => {
    for (const file of [
      'solutions/L01-xor.json',
      'solutions/L04-msb.json',
      'solutions/L07-dffe.json',
    ]) {
      const n = content.netlists[file]!;
      const r = textToNetlist(netlistToText(n), { inputs: n.inputs, outputs: n.outputs }, n.name);
      expect(r.ok, file).toBe(true);
      if (r.ok) {
        expect(r.netlist.parts).toEqual(n.parts);
        expect(r.netlist.wires).toEqual(n.wires);
      }
    }
  });

  it('reports a bad line with its number', () => {
    const r = textToNetlist('NAND n1\nFOO x\nCONST k', { inputs: [], outputs: [] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.line)).toEqual([2, 3]);
  });
});
