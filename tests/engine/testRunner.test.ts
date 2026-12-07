import { describe, expect, it } from 'vitest';
import { allInputCombinations, runVectors, MAX_EXHAUSTIVE_BITS } from '../../src/engine/index.ts';
import { compileOk, loadFixture } from '../helpers.ts';

describe('allInputCombinations', () => {
  it('lists rows in truth-table order, first pin most significant', () => {
    expect(
      allInputCombinations([
        { name: 'A', width: 1 },
        { name: 'B', width: 1 },
      ]),
    ).toEqual([
      { A: 0, B: 0 },
      { A: 0, B: 1 },
      { A: 1, B: 0 },
      { A: 1, B: 1 },
    ]);
  });

  it('handles bus inputs', () => {
    const rows = allInputCombinations([
      { name: 'S', width: 1 },
      { name: 'X', width: 2 },
    ]);
    expect(rows).toHaveLength(8);
    expect(rows[5]).toEqual({ S: 1, X: 1 });
  });

  it('refuses more than the exhaustive limit', () => {
    expect(() => allInputCombinations([{ name: 'X', width: MAX_EXHAUSTIVE_BITS + 1 }])).toThrow(
      RangeError,
    );
  });

  it('gives one empty row for a circuit with no inputs', () => {
    expect(allInputCombinations([])).toEqual([{}]);
  });
});

describe('runVectors', () => {
  it('reports pass and fail per vector and the first failure', () => {
    const c = compileOk(loadFixture('and'));
    const report = runVectors(c, [
      { inputs: { A: 1, B: 1 }, expected: { OUT: 1 } },
      { inputs: { A: 1, B: 0 }, expected: { OUT: 1 } },
      { inputs: { A: 0, B: 0 }, expected: { OUT: 1 } },
    ]);
    expect(report).toMatchObject({ passed: false, total: 3, failed: 2, firstFailure: 1 });
    expect(report.results.map((r) => r.passed)).toEqual([true, false, false]);
  });
});
