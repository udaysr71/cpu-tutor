import { describe, expect, it } from 'vitest';
import { expectedFromAssignments, runExhaustive } from '../../src/engine/index.ts';
import { compileOk, loadFixture } from '../helpers.ts';

// Reference netlists, their truth tables, and the metrics the stars will use.
const cases = [
  { fixture: 'not', expected: 'OUT = NOT A', gates: 1, depth: 1 },
  { fixture: 'and', expected: 'OUT = A AND B', gates: 2, depth: 2 },
  { fixture: 'or', expected: 'OUT = A OR B', gates: 3, depth: 2 },
  { fixture: 'nor', expected: 'OUT = NOT(A OR B)', gates: 4, depth: 3 },
  { fixture: 'xor', expected: 'OUT = A XOR B', gates: 4, depth: 3 },
];

describe('reference gates built from NAND', () => {
  for (const c of cases) {
    it(`${c.fixture.toUpperCase()} passes its truth table`, () => {
      const circuit = compileOk(loadFixture(c.fixture));
      const report = runExhaustive(circuit, expectedFromAssignments(c.expected));
      expect(report.passed).toBe(true);
      expect(report.failed).toBe(0);
      expect(report.firstFailure).toBeNull();
      expect(report.total).toBe(2 ** circuit.inputs.length);
    });

    it(`${c.fixture.toUpperCase()} has ${c.gates} NAND(s) and depth ${c.depth}`, () => {
      const circuit = compileOk(loadFixture(c.fixture));
      expect(circuit.gateCount).toBe(c.gates);
      expect(circuit.depth).toBe(c.depth);
    });
  }
});

describe('wrong answers fail', () => {
  it('NOR built as a single NAND fails, first at A=0 B=1', () => {
    const circuit = compileOk(loadFixture('nor-wrong-nand'));
    const report = runExhaustive(circuit, expectedFromAssignments('OUT = NOT(A OR B)'));
    expect(report.passed).toBe(false);
    // NAND and NOR agree on rows 00 and 11, and differ on rows 01 and 10.
    expect(report.failed).toBe(2);
    expect(report.firstFailure).toBe(1);
    const first = report.results[1]!;
    expect(first.inputs).toEqual({ A: 0, B: 1 });
    expect(first.expected).toEqual({ OUT: 0 });
    expect(first.actual).toEqual({ OUT: 1 });
    expect(first.wrongOutputs).toEqual(['OUT']);
  });

  it('NOR without the final NOT fails on every row', () => {
    const circuit = compileOk(loadFixture('nor-wrong-missing-not'));
    const report = runExhaustive(circuit, expectedFromAssignments('OUT = NOT(A OR B)'));
    expect(report.passed).toBe(false);
    expect(report.failed).toBe(4);
    expect(report.firstFailure).toBe(0);
  });
});
