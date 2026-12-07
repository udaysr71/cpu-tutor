import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { criticalPath, type Netlist } from '../../src/engine/index.ts';
import { bit, compileOk, net } from '../helpers.ts';

const solution = (name: string) =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL(`../../content/solutions/${name}.json`, import.meta.url)),
      'utf8',
    ),
  ) as Netlist;

describe('critical path', () => {
  it('follows the longest NAND chain of XOR from 4 NANDs', () => {
    const c = compileOk(solution('L01-xor'));
    expect(criticalPath(c)).toEqual({
      depth: 3,
      gates: ['n1', 'n2', 'n4'],
      input: 'A',
      output: 'OUT',
    });
  });

  it('has depth 0 and no gates for a plain wire, and agrees with the compiled depth', () => {
    const wire = compileOk(
      net({
        inputs: [bit('A')],
        outputs: [bit('OUT')],
        parts: [],
        wires: [{ from: 'A', to: 'OUT' }],
      }),
    );
    expect(criticalPath(wire)).toEqual({ depth: 0, gates: [], input: null, output: null });
    for (const name of ['L01-not', 'L01-and', 'L02-sop', 'L03-boss--mux4', 'L03-boss--mux8']) {
      const c = compileOk(solution(name));
      const p = criticalPath(c);
      expect(p.depth).toBe(c.depth);
      expect(p.gates).toHaveLength(c.depth);
      expect(p.output).not.toBeNull();
    }
  });

  it('names gates inside chips by their path, from the input side', () => {
    const c = compileOk(solution('L03-boss--mux4'));
    const p = criticalPath(c);
    expect(p.gates.every((g) => g.includes('/'))).toBe(true);
    expect(p.gates[0]!.split('/')[0]).not.toBe(p.gates.at(-1)!.split('/')[0]);
  });
});
