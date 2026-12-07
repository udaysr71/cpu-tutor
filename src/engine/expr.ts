/**
 * Small boolean expression language for 1-bit expected outputs, as used in puzzle files:
 *
 *   expected: "OUT = NOT(A OR B)"
 *   expected: "S = A XOR B; C = A AND B"
 *   truth_table_equals: "NAND(A,B)"
 *
 * Grammar (keywords are upper case):
 *   program := assign ((';' | newline) assign)*
 *   assign  := IDENT '=' expr
 *   expr    := or
 *   or      := xor (('OR' | 'NOR') xor)*
 *   xor     := and (('XOR' | 'XNOR') and)*
 *   and     := unary (('AND' | 'NAND') unary)*
 *   unary   := 'NOT' unary | primary
 *   primary := '0' | '1' | IDENT | OP '(' expr (',' expr)* ')' | '(' expr ')'
 *   OP      := NOT | AND | OR | NAND | NOR | XOR | XNOR
 *
 * Binary operators are left-associative. NAND, NOR and XNOR with more than 2 arguments
 * mean NOT(AND(...)), NOT(OR(...)) and NOT(XOR(...)).
 */
import type { PinValues } from './evaluate.ts';

export type Expr =
  | { kind: 'const'; value: 0 | 1 }
  | { kind: 'var'; name: string }
  | { kind: 'op'; op: Op; args: Expr[] };

export type Op = 'NOT' | 'AND' | 'OR' | 'NAND' | 'NOR' | 'XOR' | 'XNOR';
const OPS: readonly Op[] = ['NOT', 'AND', 'OR', 'NAND', 'NOR', 'XOR', 'XNOR'];

export interface Assignment {
  output: string;
  expr: Expr;
}

export class ExprSyntaxError extends Error {
  override name = 'ExprSyntaxError';
}

type Token = { kind: 'ident' | 'num' | 'punct' | 'sep'; text: string; pos: number };

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  const re = /[ \t\r]*(?:([A-Za-z_][A-Za-z0-9_]*)|([01])|([()=,])|([;\n]))/y;
  let pos = 0;
  while (pos < src.length) {
    if (/^[ \t\r]*$/.test(src.slice(pos))) break;
    re.lastIndex = pos;
    const m = re.exec(src);
    if (!m)
      throw new ExprSyntaxError(
        `Unexpected character at position ${pos}: "${src.slice(pos, pos + 10)}"`,
      );
    const at = m.index + m[0].length - (m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').length;
    if (m[1] !== undefined) tokens.push({ kind: 'ident', text: m[1], pos: at });
    else if (m[2] !== undefined) tokens.push({ kind: 'num', text: m[2], pos: at });
    else if (m[3] !== undefined) tokens.push({ kind: 'punct', text: m[3], pos: at });
    else tokens.push({ kind: 'sep', text: ';', pos: at });
    pos = re.lastIndex;
  }
  return tokens;
}

class Parser {
  private i = 0;
  private readonly tokens: Token[];
  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token | undefined {
    return this.tokens[this.i];
  }

  private isKeyword(...words: string[]): boolean {
    const t = this.peek();
    return t !== undefined && t.kind === 'ident' && words.includes(t.text);
  }

  private expect(text: string): void {
    const t = this.peek();
    if (!t || t.text !== text) {
      throw new ExprSyntaxError(`Expected "${text}" at position ${t?.pos ?? 'end'}.`);
    }
    this.i++;
  }

  atEnd(): boolean {
    return this.i >= this.tokens.length;
  }

  skipSeparators(): void {
    while (this.peek()?.kind === 'sep') this.i++;
  }

  program(): Assignment[] {
    const out: Assignment[] = [];
    this.skipSeparators();
    while (!this.atEnd()) {
      const t = this.peek()!;
      if (t.kind !== 'ident' || (OPS as readonly string[]).includes(t.text)) {
        throw new ExprSyntaxError(`Expected an output name at position ${t.pos}.`);
      }
      this.i++;
      this.expect('=');
      out.push({ output: t.text, expr: this.expr() });
      if (!this.atEnd() && this.peek()?.kind !== 'sep') {
        throw new ExprSyntaxError(
          `Unexpected "${this.peek()!.text}" at position ${this.peek()!.pos}.`,
        );
      }
      this.skipSeparators();
    }
    return out;
  }

  expr(): Expr {
    return this.binary(0);
  }

  private static readonly LEVELS: readonly (readonly Op[])[] = [
    ['OR', 'NOR'],
    ['XOR', 'XNOR'],
    ['AND', 'NAND'],
  ];

  private binary(level: number): Expr {
    const ops = Parser.LEVELS[level];
    if (!ops) return this.unary();
    let left = this.binary(level + 1);
    while (this.isKeyword(...ops)) {
      const op = this.peek()!.text as Op;
      this.i++;
      left = { kind: 'op', op, args: [left, this.binary(level + 1)] };
    }
    return left;
  }

  private unary(): Expr {
    const t = this.peek();
    const next = this.tokens[this.i + 1];
    if (t?.kind === 'ident' && t.text === 'NOT' && next?.text !== '(') {
      this.i++;
      return { kind: 'op', op: 'NOT', args: [this.unary()] };
    }
    return this.primary();
  }

  private primary(): Expr {
    const t = this.peek();
    if (!t) throw new ExprSyntaxError('Unexpected end of expression.');
    if (t.kind === 'num') {
      this.i++;
      return { kind: 'const', value: t.text === '1' ? 1 : 0 };
    }
    if (t.text === '(') {
      this.i++;
      const e = this.expr();
      this.expect(')');
      return e;
    }
    if (t.kind === 'ident') {
      this.i++;
      if ((OPS as readonly string[]).includes(t.text)) {
        const op = t.text as Op;
        this.expect('(');
        const args = [this.expr()];
        while (this.peek()?.text === ',') {
          this.i++;
          args.push(this.expr());
        }
        this.expect(')');
        if (op === 'NOT' ? args.length !== 1 : args.length < 2) {
          throw new ExprSyntaxError(
            `${op} at position ${t.pos} has the wrong number of arguments.`,
          );
        }
        return { kind: 'op', op, args };
      }
      return { kind: 'var', name: t.text };
    }
    throw new ExprSyntaxError(`Unexpected "${t.text}" at position ${t.pos}.`);
  }
}

/** Parses a program of output assignments. */
export function parseAssignments(src: string): Assignment[] {
  const assignments = new Parser(tokenize(src)).program();
  const seen = new Set<string>();
  for (const a of assignments) {
    if (seen.has(a.output)) throw new ExprSyntaxError(`Output "${a.output}" is assigned twice.`);
    seen.add(a.output);
  }
  if (assignments.length === 0) throw new ExprSyntaxError('No assignments found.');
  return assignments;
}

/** Parses one expression with no assignment, for example "NAND(A,B)". */
export function parseExpression(src: string): Expr {
  const p = new Parser(tokenize(src));
  const e = p.expr();
  if (!p.atEnd()) throw new ExprSyntaxError('Unexpected text after the expression.');
  return e;
}

/** Names of the variables an expression reads, sorted. */
export function variablesOf(e: Expr, into = new Set<string>()): Set<string> {
  if (e.kind === 'var') into.add(e.name);
  else if (e.kind === 'op') for (const a of e.args) variablesOf(a, into);
  return into;
}

/** Evaluates a 1-bit expression. Every variable must be 0 or 1. */
export function evalExpr(e: Expr, env: PinValues): 0 | 1 {
  switch (e.kind) {
    case 'const':
      return e.value;
    case 'var': {
      const v = env[e.name];
      if (v !== 0 && v !== 1)
        throw new RangeError(`Variable "${e.name}" must be 0 or 1, not ${String(v)}.`);
      return v;
    }
    case 'op': {
      const vals = e.args.map((a) => evalExpr(a, env));
      const and = vals.every((v) => v === 1) ? 1 : 0;
      const or = vals.some((v) => v === 1) ? 1 : 0;
      const xor = (vals.reduce<number>((s, v) => s + v, 0) % 2) as 0 | 1;
      switch (e.op) {
        case 'NOT':
          return vals[0] === 1 ? 0 : 1;
        case 'AND':
          return and;
        case 'OR':
          return or;
        case 'NAND':
          return and === 1 ? 0 : 1;
        case 'NOR':
          return or === 1 ? 0 : 1;
        case 'XOR':
          return xor;
        case 'XNOR':
          return xor === 1 ? 0 : 1;
      }
    }
  }
}

/** Turns an `expected` program into a function from input values to expected output values. */
export function expectedFromAssignments(src: string): (inputs: PinValues) => PinValues {
  const assignments = parseAssignments(src);
  return (inputs) => {
    const out: PinValues = {};
    for (const a of assignments) out[a.output] = evalExpr(a.expr, inputs);
    return out;
  };
}
