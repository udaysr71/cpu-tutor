import { describe, expect, it } from 'vitest';
import {
  behaviorFromFormula,
  evalFormula,
  FormulaSyntaxError,
  GradeSpecError,
  parseFormulas,
  wrap,
} from '../../src/engine/index.ts';

const val = (src: string, env: Record<string, number> = {}) =>
  evalFormula(parseFormulas(`OUT = ${src}`)[0]!.formula, env);

describe('integer formulas', () => {
  it('evaluates arithmetic, bit operations and comparisons with C-like precedence', () => {
    expect(val('1 + 2 * 3')).toBe(7);
    expect(val('(1 + 2) * 3')).toBe(9);
    expect(val('0xF0 | 0b1010')).toBe(0xfa);
    expect(val('0xFF & ~0x0F')).toBe(0xf0);
    expect(val('5 ^ 3')).toBe(6);
    expect(val('1 << 8')).toBe(256);
    expect(val('255 >> 4')).toBe(15);
    expect(val('-7 / 2')).toBe(-4);
    expect(val('-7 % 4')).toBe(1);
    expect(val('A + 1 == 4', { A: 3 })).toBe(1);
    expect(val('A < B', { A: 3, B: 2 })).toBe(0);
    expect(val('!A', { A: 0 })).toBe(1);
    expect(val('A > 2 ? 10 : 20', { A: 3 })).toBe(10);
    expect(val('A & 1 == 1', { A: 3 })).toBe(1); // == binds tighter than &: A & (1 == 1)
  });

  it('reads signed values and bits', () => {
    expect(val('signed(A, 4)', { A: 0b1010 })).toBe(-6);
    expect(val('signed(A, 4)', { A: 0b0110 })).toBe(6);
    expect(val('signed(A, 8)', { A: 255 })).toBe(-1);
    expect(val('bit(A, 7)', { A: 128 })).toBe(1);
    expect(val('bit(A, 0)', { A: 128 })).toBe(0);
    expect(wrap(-1, 8)).toBe(255);
    expect(wrap(256 + 5, 8)).toBe(5);
  });

  it('wraps each output to its pin width; checks outputs and inputs', () => {
    const pins = {
      inputs: [{ name: 'A', width: 4 }],
      outputs: [
        { name: 'OUT', width: 8 },
        { name: 'N', width: 1 },
      ],
    };
    const b = behaviorFromFormula('OUT = signed(A, 4)\nN = signed(A, 4) < 0', pins);
    expect(b.run({ A: 0b1010 })).toEqual({ OUT: 0xfa, N: 1 });
    expect(b.run({ A: 0b0101 })).toEqual({ OUT: 5, N: 0 });
    expect(() => behaviorFromFormula('OUT = A', pins)).toThrow(GradeSpecError);
    expect(() => behaviorFromFormula('OUT = B; N = 0', pins)).toThrow(/not an input/);
  });

  it('rejects bad syntax with a clear message', () => {
    expect(() => parseFormulas('OUT = (A + 1')).toThrow(FormulaSyntaxError);
    expect(() => parseFormulas('OUT = foo(A)')).toThrow(/Unknown function/);
    expect(() => parseFormulas('OUT = signed(A)')).toThrow(/2 arguments/);
    expect(() => parseFormulas('OUT = A $ B')).toThrow(/Unexpected/);
    expect(() => parseFormulas('')).toThrow(/empty/);
  });
});
