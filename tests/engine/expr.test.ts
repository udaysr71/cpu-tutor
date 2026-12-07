import { describe, expect, it } from 'vitest';
import {
  ExprSyntaxError,
  evalExpr,
  expectedFromAssignments,
  parseAssignments,
  parseExpression,
  variablesOf,
} from '../../src/engine/index.ts';

const truth = (src: string) =>
  [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ].map(([A, B]) => evalExpr(parseExpression(src), { A: A!, B: B! }));

describe('expression language', () => {
  it('evaluates every operator in infix and function form', () => {
    expect(truth('A AND B')).toEqual([0, 0, 0, 1]);
    expect(truth('AND(A, B)')).toEqual([0, 0, 0, 1]);
    expect(truth('A OR B')).toEqual([0, 1, 1, 1]);
    expect(truth('NAND(A,B)')).toEqual([1, 1, 1, 0]);
    expect(truth('A NOR B')).toEqual([1, 0, 0, 0]);
    expect(truth('A XOR B')).toEqual([0, 1, 1, 0]);
    expect(truth('XNOR(A, B)')).toEqual([1, 0, 0, 1]);
    expect(truth('NOT A')).toEqual([1, 1, 0, 0]);
    expect(truth('NOT(A OR B)')).toEqual([1, 0, 0, 0]);
    expect(truth('1')).toEqual([1, 1, 1, 1]);
  });

  it('uses precedence NOT > AND > XOR > OR', () => {
    // A OR B AND 0 = A OR (B AND 0) = A
    expect(truth('A OR B AND 0')).toEqual([0, 0, 1, 1]);
    // NOT A AND B = (NOT A) AND B
    expect(truth('NOT A AND B')).toEqual([0, 1, 0, 0]);
    // A XOR B OR 1 = (A XOR B) OR 1
    expect(truth('A XOR B OR 1')).toEqual([1, 1, 1, 1]);
  });

  it('parses several outputs separated by ";" or a new line', () => {
    const f = expectedFromAssignments('S = A XOR B; C = A AND B\nN = NOT A');
    expect(f({ A: 1, B: 1 })).toEqual({ S: 0, C: 1, N: 0 });
    expect(parseAssignments('OUT = A').map((a) => a.output)).toEqual(['OUT']);
  });

  it('lists variables', () => {
    expect([...variablesOf(parseExpression('NAND(A, NOT C) OR B'))].sort()).toEqual([
      'A',
      'B',
      'C',
    ]);
  });

  it('rejects bad text', () => {
    expect(() => parseAssignments('')).toThrow(ExprSyntaxError);
    expect(() => parseAssignments('OUT = ')).toThrow(ExprSyntaxError);
    expect(() => parseAssignments('OUT = A B')).toThrow(ExprSyntaxError);
    expect(() => parseAssignments('OUT = A; OUT = B')).toThrow(/assigned twice/);
    expect(() => parseExpression('AND(A)')).toThrow(/wrong number/);
    expect(() => parseExpression('A + B')).toThrow(ExprSyntaxError);
    expect(() => evalExpr(parseExpression('A'), { A: 2 })).toThrow(RangeError);
  });
});
