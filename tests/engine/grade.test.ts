import { describe, expect, it } from 'vitest';
import {
  behaviorFromExpression,
  buildVectors,
  grade,
  GradeSpecError,
  seededRandomInputs,
  starsFor,
  type GradeSpec,
} from '../../src/engine/index.ts';
import { loadFixture } from '../helpers.ts';

const bit = (name: string) => ({ name, width: 1 });
const norSpec: GradeSpec = {
  allowed_parts: ['NAND', 'NOT', 'OR'],
  pins: { inputs: [bit('A'), bit('B')], outputs: [bit('OUT')] },
  tests: { mode: 'exhaustive', expected: 'OUT = NOT(A OR B)' },
  stars: { gates: [6, 5, 4], depth: [4, 3, 3] },
  misconceptions: [
    {
      match: { truth_table_equals: 'NAND(A,B)' },
      hint: 'NAND hint',
      error_type: 'confused-nand-nor',
    },
    { match: { truth_table_equals: 'A OR B' }, hint: 'OR hint', error_type: 'forgot-final-not' },
  ],
};
const ctx = { netlists: {} };

describe('grade', () => {
  it('passes the reference NOR with 3 stars', () => {
    const r = grade(norSpec, loadFixture('nor'), ctx);
    expect(r).toMatchObject({
      status: 'pass',
      gateCount: 4,
      depth: 3,
      stars: 3,
      misconceptions: [],
    });
  });

  it('fails a NAND and names the misconception', () => {
    const r = grade(norSpec, loadFixture('nor-wrong-nand'), ctx);
    expect(r.status).toBe('fail');
    expect(r.stars).toBe(0);
    expect(r.misconceptions).toEqual([{ error_type: 'confused-nand-nor', hint: 'NAND hint' }]);
    expect(r.tests?.firstFailure).toBe(1);
  });

  it('matches the second misconception for OR without NOT', () => {
    const r = grade(norSpec, loadFixture('nor-wrong-missing-not'), ctx);
    expect(r.misconceptions.map((m) => m.error_type)).toEqual(['forgot-final-not']);
  });

  it('rejects parts that are not allowed', () => {
    const r = grade({ ...norSpec, allowed_parts: ['NAND'] }, loadFixture('nor'), ctx);
    expect(r.status).toBe('invalid');
    expect(r.issues).toEqual([
      expect.objectContaining({ code: 'part-not-allowed', refs: ['or1', 'inv'] }),
    ]);
  });

  it('rejects wrong pins', () => {
    const r = grade(norSpec, loadFixture('not'), ctx);
    expect(r.status).toBe('invalid');
    expect(r.issues[0]?.code).toBe('pin-mismatch');
  });

  it('reports netlist errors as invalid', () => {
    const n = loadFixture('nor');
    n.wires.pop();
    const r = grade(norSpec, n, ctx);
    expect(r.status).toBe('invalid');
    expect(r.netlistErrors.map((e) => e.code)).toEqual(['unconnected-output']);
  });

  it('appends hidden tests after the visible ones', () => {
    const spec: GradeSpec = {
      ...norSpec,
      hidden_tests: [{ inputs: { A: 1, B: 1 }, expected: { OUT: 0 } }],
    };
    const r = grade(spec, loadFixture('nor'), ctx);
    expect(r.hiddenFrom).toBe(4);
    expect(r.tests?.total).toBe(5);
  });
});

describe('stars', () => {
  it('counts targets met, takes the lowest metric, and gives at least 1', () => {
    const t = {
      gates: [6, 5, 4] as [number, number, number],
      depth: [4, 3, 3] as [number, number, number],
    };
    expect(starsFor(t, 4, 3)).toBe(3);
    expect(starsFor(t, 5, 3)).toBe(2);
    expect(starsFor(t, 4, 4)).toBe(1);
    expect(starsFor(t, 9, 9)).toBe(1);
    expect(starsFor(undefined, 100, 100)).toBe(1);
  });
});

describe('test vectors', () => {
  it('seeded random rows are the same for the same seed and differ for another seed', () => {
    const pins = [
      { name: 'X', width: 8 },
      { name: 'Y', width: 16 },
    ];
    const a = seededRandomInputs(pins, 99, 50);
    expect(seededRandomInputs(pins, 99, 50)).toEqual(a);
    expect(seededRandomInputs(pins, 100, 50)).not.toEqual(a);
    for (const row of a) {
      expect(row['X']).toBeLessThan(256);
      expect(row['Y']).toBeLessThan(65536);
    }
  });

  it('puts edge cases first in seeded_random mode', () => {
    const spec: GradeSpec = {
      ...norSpec,
      tests: {
        mode: 'seeded_random',
        expected: 'OUT = A NOR B',
        seed: 1,
        count: 3,
        edge_cases: [{ A: 1, B: 1 }],
      },
    };
    const { vectors } = buildVectors(spec, ctx);
    expect(vectors).toHaveLength(4);
    expect(vectors[0]).toEqual({ inputs: { A: 1, B: 1 }, expected: { OUT: 0 } });
  });

  it('reports content faults as GradeSpecError', () => {
    const bad = (tests: GradeSpec['tests']) => () => buildVectors({ ...norSpec, tests }, ctx);
    expect(bad({ mode: 'exhaustive', expected: 'OUT = C' })).toThrow(GradeSpecError);
    expect(bad({ mode: 'exhaustive', expected: 'X = A' })).toThrow(/assigns/);
    expect(bad({ mode: 'exhaustive', reference: 'missing.json' })).toThrow(/not loaded/);
    expect(bad({ mode: 'vectors', vectors: [{ inputs: { A: 1 }, expected: { OUT: 0 } }] })).toThrow(
      /no value for "B"/,
    );
    expect(bad({ mode: 'vectors', vectors: [{ inputs: { A: 2, B: 0 }, expected: {} }] })).toThrow(
      /does not fit/,
    );
    expect(bad({ mode: 'clocked', vectors: [] })).toThrow(/at least one step/);
    expect(() =>
      buildVectors(
        { ...norSpec, pins: { inputs: [{ name: 'X', width: 17 }], outputs: [bit('OUT')] } },
        ctx,
      ),
    ).toThrow(/seeded_random/);
  });

  it('turns a bare expression into the single output', () => {
    const b = behaviorFromExpression('NAND(A,B)', norSpec.pins);
    expect(b.run({ A: 1, B: 1 })).toEqual({ OUT: 0 });
    expect(() =>
      behaviorFromExpression('A', { inputs: [bit('A')], outputs: [bit('X'), bit('Y')] }),
    ).toThrow(/several outputs/);
  });
});
