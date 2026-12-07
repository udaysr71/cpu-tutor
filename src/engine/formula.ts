/**
 * Integer formulas for bus puzzles (World 2): the expected outputs of a puzzle whose pins are
 * wider than 1 bit. The 1-bit expression language (expr.ts) stays for gate puzzles.
 *
 *   formula: "OUT = signed(A, 4)"
 *   formula: "S = A + B; C = (A + B) >> 8"
 *
 * Grammar:
 *   program := assign ((';' | newline) assign)*
 *   assign  := IDENT '=' expr
 *   expr    := or ('?' expr ':' expr)?
 *   or      := xor ('|' xor)*
 *   xor     := and ('^' and)*
 *   and     := cmp ('&' cmp)*
 *   cmp     := shift (('==' | '!=' | '<' | '<=' | '>' | '>=') shift)?
 *   shift   := add (('<<' | '>>') add)*
 *   add     := mul (('+' | '-') mul)*
 *   mul     := unary (('*' | '/' | '%') unary)*
 *   unary   := ('-' | '~' | '!') unary | primary
 *   primary := NUMBER | IDENT | IDENT '(' expr (',' expr)* ')' | '(' expr ')'
 *   NUMBER  := decimal | 0x hex | 0b binary
 *
 * Values are integers. An input pin reads as its unsigned value. Functions:
 *   signed(x, w)  the low w bits of x as a two's complement number
 *   bit(x, i)     bit i of x (0 = LSB)
 * Comparisons and ! give 1 or 0. / and >> round down. & | ^ ~ work on 31-bit two's complement.
 * Each output takes its value modulo 2^width, so -1 on an 8-bit pin is 255.
 */
import type { PinValues } from './evaluate.ts';

export class FormulaSyntaxError extends Error {
  override name = 'FormulaSyntaxError';
}

export type Formula =
  | { kind: 'num'; value: number }
  | { kind: 'var'; name: string }
  | { kind: 'un'; op: '-' | '~' | '!'; arg: Formula }
  | { kind: 'bin'; op: BinOp; a: Formula; b: Formula }
  | { kind: 'if'; cond: Formula; then: Formula; else: Formula }
  | { kind: 'call'; fn: 'signed' | 'bit'; args: Formula[] };

type BinOp =
  | '|'
  | '^'
  | '&'
  | '=='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | '<<'
  | '>>'
  | '+'
  | '-'
  | '*'
  | '/'
  | '%';

export interface FormulaAssignment {
  output: string;
  formula: Formula;
}

const FUNCTIONS = { signed: 2, bit: 2 } as const;
const TOKEN =
  /[ \t\r]*(0x[0-9a-fA-F]+|0b[01]+|\d+|[A-Za-z_][A-Za-z0-9_]*|==|!=|<=|>=|<<|>>|[-+*/%&|^~!<>()?:,=;\n])/y;

function tokenize(src: string): string[] {
  const out: string[] = [];
  TOKEN.lastIndex = 0;
  let i = 0;
  while (i < src.length) {
    if (/^[ \t\r]*$/.test(src.slice(i))) break;
    TOKEN.lastIndex = i;
    const m = TOKEN.exec(src);
    if (!m) throw new FormulaSyntaxError(`Unexpected text at "${src.slice(i, i + 10).trim()}".`);
    out.push(m[1]!);
    i = TOKEN.lastIndex;
  }
  return out;
}

class Parser {
  private i = 0;
  private readonly t: string[];
  constructor(tokens: string[]) {
    this.t = tokens;
  }
  peek(): string | undefined {
    return this.t[this.i];
  }
  next(): string {
    const x = this.t[this.i++];
    if (x === undefined) throw new FormulaSyntaxError('The formula ends too early.');
    return x;
  }
  expect(x: string): void {
    const got = this.next();
    if (got !== x) throw new FormulaSyntaxError(`Expected "${x}", found "${got}".`);
  }
  done(): boolean {
    return this.i >= this.t.length;
  }
  skipBreaks(): void {
    while (this.peek() === '\n' || this.peek() === ';') this.i++;
  }

  program(): FormulaAssignment[] {
    const out: FormulaAssignment[] = [];
    this.skipBreaks();
    while (!this.done()) {
      const output = this.next();
      if (!/^[A-Za-z_]/.test(output))
        throw new FormulaSyntaxError(`Expected an output name, found "${output}".`);
      this.expect('=');
      out.push({ output, formula: this.expr() });
      if (!this.done() && this.peek() !== '\n' && this.peek() !== ';')
        throw new FormulaSyntaxError(`Unexpected "${this.peek()}" after the formula of ${output}.`);
      this.skipBreaks();
    }
    if (out.length === 0) throw new FormulaSyntaxError('The formula is empty.');
    return out;
  }

  expr(): Formula {
    const cond = this.binary(0);
    if (this.peek() !== '?') return cond;
    this.next();
    const then = this.expr();
    this.expect(':');
    return { kind: 'if', cond, then, else: this.expr() };
  }

  private static LEVELS: readonly (readonly BinOp[])[] = [
    ['|'],
    ['^'],
    ['&'],
    ['==', '!=', '<', '<=', '>', '>='],
    ['<<', '>>'],
    ['+', '-'],
    ['*', '/', '%'],
  ];

  binary(level: number): Formula {
    if (level >= Parser.LEVELS.length) return this.unary();
    const ops = Parser.LEVELS[level]!;
    let a = this.binary(level + 1);
    // Comparisons do not chain.
    const chain = level !== 3;
    while (ops.includes(this.peek() as BinOp)) {
      const op = this.next() as BinOp;
      a = { kind: 'bin', op, a, b: this.binary(level + 1) };
      if (!chain) break;
    }
    return a;
  }

  unary(): Formula {
    const x = this.peek();
    if (x === '-' || x === '~' || x === '!') {
      this.next();
      return { kind: 'un', op: x, arg: this.unary() };
    }
    return this.primary();
  }

  primary(): Formula {
    const x = this.next();
    if (x === '(') {
      const e = this.expr();
      this.expect(')');
      return e;
    }
    if (/^(0x|0b|\d)/.test(x)) {
      const value = x.startsWith('0b') ? parseInt(x.slice(2), 2) : Number(x);
      return { kind: 'num', value };
    }
    if (/^[A-Za-z_]/.test(x)) {
      if (this.peek() !== '(') return { kind: 'var', name: x };
      if (!(x in FUNCTIONS)) throw new FormulaSyntaxError(`Unknown function "${x}".`);
      this.next();
      const args = [this.expr()];
      while (this.peek() === ',') {
        this.next();
        args.push(this.expr());
      }
      this.expect(')');
      const fn = x as keyof typeof FUNCTIONS;
      if (args.length !== FUNCTIONS[fn])
        throw new FormulaSyntaxError(`${fn}() needs ${FUNCTIONS[fn]} arguments.`);
      return { kind: 'call', fn, args };
    }
    throw new FormulaSyntaxError(`Unexpected "${x}".`);
  }
}

/** Parses "OUT = …" assignments, one per line or separated by ";". */
export function parseFormulas(src: string): FormulaAssignment[] {
  return new Parser(tokenize(src)).program();
}

/** Input names a formula reads. */
export function formulaVariables(f: Formula, into = new Set<string>()): Set<string> {
  switch (f.kind) {
    case 'var':
      into.add(f.name);
      break;
    case 'un':
      formulaVariables(f.arg, into);
      break;
    case 'bin':
      formulaVariables(f.a, into);
      formulaVariables(f.b, into);
      break;
    case 'if':
      formulaVariables(f.cond, into);
      formulaVariables(f.then, into);
      formulaVariables(f.else, into);
      break;
    case 'call':
      for (const a of f.args) formulaVariables(a, into);
      break;
  }
  return into;
}

const b = (x: boolean) => (x ? 1 : 0);

/** The integer value of a formula for these input values. */
export function evalFormula(f: Formula, env: PinValues): number {
  switch (f.kind) {
    case 'num':
      return f.value;
    case 'var': {
      const v = env[f.name];
      if (v === undefined) throw new FormulaSyntaxError(`"${f.name}" is not an input.`);
      return v;
    }
    case 'un': {
      const x = evalFormula(f.arg, env);
      return f.op === '-' ? -x : f.op === '~' ? ~x : b(x === 0);
    }
    case 'if':
      return evalFormula(f.cond, env) !== 0 ? evalFormula(f.then, env) : evalFormula(f.else, env);
    case 'call': {
      const [x, n] = f.args.map((a) => evalFormula(a, env)) as [number, number];
      if (f.fn === 'bit') return Math.floor(x / 2 ** n) % 2 === 0 ? 0 : 1;
      const low = ((x % 2 ** n) + 2 ** n) % 2 ** n;
      return low >= 2 ** (n - 1) ? low - 2 ** n : low;
    }
    case 'bin': {
      const x = evalFormula(f.a, env);
      const y = evalFormula(f.b, env);
      switch (f.op) {
        case '|':
          return x | y;
        case '^':
          return x ^ y;
        case '&':
          return x & y;
        case '==':
          return b(x === y);
        case '!=':
          return b(x !== y);
        case '<':
          return b(x < y);
        case '<=':
          return b(x <= y);
        case '>':
          return b(x > y);
        case '>=':
          return b(x >= y);
        case '<<':
          return x * 2 ** y;
        case '>>':
          return Math.floor(x / 2 ** y);
        case '+':
          return x + y;
        case '-':
          return x - y;
        case '*':
          return x * y;
        case '/':
          if (y === 0) throw new FormulaSyntaxError('Division by 0.');
          return Math.floor(x / y);
        case '%':
          if (y === 0) throw new FormulaSyntaxError('Division by 0.');
          return ((x % y) + y) % y;
      }
    }
  }
}

/** A value on a pin of this width: modulo 2^width. */
export const wrap = (v: number, width: number): number =>
  ((v % 2 ** width) + 2 ** width) % 2 ** width;
