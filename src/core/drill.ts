/**
 * Drill cards: procedural retrieval in mixed formats. Each review of a drill card
 * shows a new variant, seeded by the card id and the number of reviews before it, so the same log
 * always gives the same variants (CLAUDE.md rule 3). The engine's expression evaluator gives every
 * answer (rule 4).
 *
 * Formats:
 * - predict: a member and one input row → the output (0 or 1);
 * - which: a full truth table → which member of the family gives it;
 * - row: a member's truth table with one output hidden → the hidden output;
 * - convert: a value in one number format → the same bits in another;
 * - flags: an addition or subtraction → the carry and overflow flags it sets;
 * - latch-ff: a CLK, D and Q table → was it made by a D latch or a flip-flop;
 * - hazard: two instructions → RAW, WAR, WAW or none;
 * - miss: three accesses to a small direct-mapped cache → what the third one is;
 * - predictor: a 2-bit predictor state and outcomes → its state after them;
 * - decode: one byte of the course CPU → its instruction.
 * Every case comes from the seeded generator, so the same log gives the same cases.
 */
import {
  evalExpr,
  evalFormula,
  parseExpression,
  parseFormulas,
  wrap,
  type Card,
  type DrillFamily,
} from '../engine/index.ts';
import { disassembleAt, hex2 } from '../engine/isa.ts';
import { formatValue, type NumberFormat } from './numbers.ts';
import { createRng, hashString, type Rng } from './rng.ts';

export interface DrillRow {
  values: (0 | 1)[];
  /** The output; null for the hidden row of a "row" drill. */
  out: 0 | 1 | null;
}

export interface DrillVariant {
  /** The question (STE-80). */
  prompt: string;
  /** A truth table to show, for "which" and "row". */
  table?: { inputs: string[]; rows: DrillRow[]; output?: string };
  choices: string[];
  /** Index of the right choice. */
  answer: number;
  /** Shown after the answer: the rule that gives it. */
  explain: string;
}

/** Bits of a row number, first input = high bit. */
const rowValues = (row: number, n: number): (0 | 1)[] =>
  Array.from({ length: n }, (_, i) => ((row >> (n - 1 - i)) & 1) as 0 | 1);

function outputs(family: DrillFamily, expr: string): (0 | 1)[] {
  const e = parseExpression(expr);
  const n = family.inputs.length;
  return Array.from({ length: 2 ** n }, (_, row) =>
    evalExpr(e, Object.fromEntries(family.inputs.map((name, i) => [name, rowValues(row, n)[i]!]))),
  );
}

const assign = (inputs: readonly string[], values: readonly number[]) =>
  inputs.map((name, i) => `${name} = ${values[i]}`).join(', ');

/** The seed of a card's variant at its `reviews`-th review (0 = the first). */
export const drillSeed = (cardId: string, reviews: number): number =>
  hashString(`drill:${cardId}#${reviews}`);

const FORMAT_NAME: Record<NumberFormat, string> = {
  bin: 'binary',
  hex: 'hex',
  unsigned: 'unsigned decimal',
  signed: 'signed decimal',
};
const FORMATS: readonly NumberFormat[] = ['bin', 'hex', 'unsigned', 'signed'];

/**
 * A convert variant: a value in one format, pick the same bits in another. The wrong choices are
 * the classic mistakes: the other signedness, one's complement, off by one, a flipped bit.
 */
function convertVariant(width: number, rng: Rng): DrillVariant {
  const v = rng.int(0, 2 ** width - 1);
  const from = FORMATS[rng.int(0, 3)]!;
  let to = FORMATS[rng.int(0, 2)]!;
  if (to === from) to = FORMATS[3]!;
  const mask = 2 ** width - 1;
  const show = (x: number) => formatValue(x, width, to);
  const answer = show(v);
  const wrong: string[] = [];
  const add = (text: string) => {
    if (text !== answer && !wrong.includes(text)) wrong.push(text);
  };
  // The other signedness: the bits read as unsigned when they are signed, or the other way round.
  if (to === 'signed') add(formatValue(v, width, 'unsigned'));
  if (to === 'unsigned') add(formatValue(v, width, 'signed'));
  add(show(~v & mask));
  add(show((v + 1) & mask));
  while (wrong.length < 3) add(show(v ^ (1 << rng.int(0, width - 1))));
  const choices = [answer, ...wrong.slice(0, 3)];
  // A fixed shuffle from the same generator.
  for (let i = choices.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [choices[i], choices[j]] = [choices[j]!, choices[i]!];
  }
  return {
    prompt: `${width} bits: ${formatValue(v, width, from)} in ${FORMAT_NAME[from]}. Which ${FORMAT_NAME[to]} value has the same bits?`,
    choices,
    answer: choices.indexOf(answer),
    explain: `The bits are ${formatValue(v, width, 'bin')}. In ${FORMAT_NAME[to]} they are ${answer}.`,
  };
}

/** The flags of A + B and A − B, from the engine's formula evaluator (CLAUDE.md rule 4). */
const FLAG_FORMULAS = (w: number) =>
  parseFormulas(
    [
      `CADD = (A + B) >> ${w}`,
      `VADD = (signed(A, ${w}) + signed(B, ${w}) < -${2 ** (w - 1)}) | (signed(A, ${w}) + signed(B, ${w}) > ${2 ** (w - 1) - 1})`,
      'CSUB = A >= B',
      `VSUB = (signed(A, ${w}) - signed(B, ${w}) < -${2 ** (w - 1)}) | (signed(A, ${w}) - signed(B, ${w}) > ${2 ** (w - 1) - 1})`,
    ].join('; '),
  );

const FLAG_CHOICES = ['No flag', 'C only', 'V only', 'C and V'];

/**
 * A flags variant: a seeded addition or subtraction. Pick the flags it sets: C (carry, the
 * unsigned result does not fit; for a subtraction, no borrow) and V (overflow, the signed result
 * does not fit).
 */
function flagsVariant(width: number, rng: Rng): DrillVariant {
  const a = rng.int(0, 2 ** width - 1);
  const b = rng.int(0, 2 ** width - 1);
  const sub = rng.int(0, 1) === 1;
  const env = { A: a, B: b };
  const f = Object.fromEntries(
    FLAG_FORMULAS(width).map((x) => [x.output, evalFormula(x.formula, env)]),
  );
  const c = sub ? f.CSUB! : f.CADD!;
  const v = sub ? f.VSUB! : f.VADD!;
  const op = sub ? '−' : '+';
  const result = wrap(sub ? a - b : a + b, width);
  const u = (x: number) => formatValue(x, width, 'unsigned');
  const s = (x: number) => formatValue(x, width, 'signed');
  return {
    prompt: `${width} bits: ${formatValue(a, width, 'hex')} ${op} ${formatValue(b, width, 'hex')}. Which flags does the ALU set?`,
    choices: FLAG_CHOICES,
    answer: c + 2 * v,
    explain: `Unsigned: ${u(a)} ${op} ${u(b)}, C = ${c}. Signed: ${s(a)} ${op} ${s(b)}, V = ${v}. The result is ${formatValue(result, width, 'hex')}.${sub ? ' In a subtraction, C = 1 means A ≥ B: no borrow.' : ''}`,
  };
}

/** A D latch follows D while CLK = 1; a rising-edge flip-flop takes D only when CLK goes 0 → 1. */
function latchFfVariant(rng: Rng): DrillVariant {
  const CLK: (0 | 1)[] = [0, 1, 1, 0, 1, 1];
  for (;;) {
    const D = CLK.map(() => rng.int(0, 1) as 0 | 1);
    let ql: 0 | 1 = 0;
    let qf: 0 | 1 = 0;
    const latch: (0 | 1)[] = [];
    const ff: (0 | 1)[] = [];
    CLK.forEach((c, i) => {
      if (c === 1) ql = D[i]!;
      if (c === 1 && (i === 0 || CLK[i - 1] === 0)) qf = D[i]!;
      latch.push(ql);
      ff.push(qf);
    });
    if (latch.join() === ff.join()) continue;
    const isLatch = rng.int(0, 1) === 1;
    const q = isLatch ? latch : ff;
    const choices = ['A D latch', 'A rising-edge D flip-flop'];
    return {
      prompt: 'Each row is one moment, in order. Q starts at 0. Which part gives this Q?',
      table: {
        inputs: ['CLK', 'D'],
        output: 'Q',
        rows: CLK.map((c, i) => ({ values: [c, D[i]!], out: q[i]! })),
      },
      choices,
      answer: isLatch ? 0 : 1,
      explain: isLatch
        ? 'Q follows D in every row with CLK = 1: a latch is open while the clock is 1.'
        : 'Q changes only in the rows where CLK goes from 0 to 1: a flip-flop takes D at the rising edge.',
    };
  }
}

const HAZARDS = ['RAW', 'WAR', 'WAW', 'None'];

/** Two instructions in the form "R1 = R2 + R3"; the dependency of the second on the first. */
function hazardVariant(rng: Rng): DrillVariant {
  const target = HAZARDS[rng.int(0, 3)]!;
  const reg = () => rng.int(0, 7);
  for (;;) {
    const [d1, a1, b1, d2, a2, b2] = [reg(), reg(), reg(), reg(), reg(), reg()];
    if (a1 === b1 || a2 === b2 || d1 === a1 || d1 === b1 || d2 === a2 || d2 === b2) continue;
    const raw = a2 === d1 || b2 === d1;
    const war = d2 === a1 || d2 === b1;
    const waw = d2 === d1;
    const kinds = [raw && 'RAW', war && 'WAR', waw && 'WAW'].filter(Boolean);
    const kind = kinds.length === 0 ? 'None' : kinds.length === 1 ? kinds[0]! : null;
    if (kind !== target) continue;
    const op = ['+', '−', 'AND', 'OR'];
    const i1 = `R${d1} = R${a1} ${op[rng.int(0, 3)]} R${b1}`;
    const i2 = `R${d2} = R${a2} ${op[rng.int(0, 3)]} R${b2}`;
    const why: Record<string, string> = {
      RAW: `I2 reads R${d1}, which I1 writes: read after write, a true dependency.`,
      WAR: `I2 writes R${d2}, which I1 reads: write after read. Renaming removes it.`,
      WAW: `Both write R${d1}: write after write. Renaming removes it.`,
      None: 'I2 reads no register that I1 writes, and writes none that I1 reads or writes.',
    };
    return {
      prompt: `I1: ${i1}. I2: ${i2}. Which dependency does I2 have on I1?`,
      choices: HAZARDS,
      answer: HAZARDS.indexOf(target),
      explain: why[target]!,
    };
  }
}

const MISSES = ['Hit', 'Compulsory miss', 'Conflict miss', 'Capacity miss'];

/** 4 lines of 4 bytes, direct-mapped, empty at the start: offset bits 1–0, index bits 3–2. */
function missVariant(rng: Rng): DrillVariant {
  const target = MISSES[rng.int(0, 2)]!;
  const hex = (a: number) => `0x${a.toString(16).toUpperCase().padStart(2, '0')}`;
  const addr = (tag: number, index: number) => (tag << 4) | (index << 2) | rng.int(0, 3);
  const ta = rng.int(0, 15);
  const ia = rng.int(0, 3);
  const a = addr(ta, ia);
  const other = (t: number) => (t + rng.int(1, 15)) % 16;
  let b: number;
  let c: number;
  if (target === 'Hit') {
    b = addr(other(ta), (ia + rng.int(1, 3)) % 4);
    c = addr(ta, ia);
  } else if (target === 'Conflict miss') {
    b = addr(other(ta), ia);
    c = addr(ta, ia);
  } else {
    const tb = other(ta);
    b = addr(tb, rng.int(0, 3));
    let tc = other(ta);
    while (tc === tb) tc = other(ta);
    c = addr(tc, rng.int(0, 3));
  }
  const ix = (x: number) => (x >> 2) & 3;
  const explain: Record<string, string> = {
    Hit: `${hex(c)} is in the same block as ${hex(a)}, and ${hex(b)} went to another line (index ${ix(b)}).`,
    'Conflict miss': `${hex(b)} has index ${ix(b)} too, so it threw out the block of ${hex(a)}, which ${hex(c)} needs again.`,
    'Compulsory miss': `No earlier access touched the block of ${hex(c)}: the first touch of a block always misses.`,
  };
  return {
    prompt: `A direct-mapped cache of 4 lines of 4 bytes starts empty. Accesses: ${hex(a)}, ${hex(b)}, ${hex(c)}. What is the third access?`,
    choices: MISSES,
    answer: MISSES.indexOf(target),
    explain: explain[target]!,
  };
}

/** One-byte register instructions of the course CPU: AND … SHR, MOV, CMP, LD, ST. */
const DECODE_OPS = [0x0, 0x1, 0x2, 0x3, 0x4, 0x5, 0x6, 0x7, 0x8, 0xa, 0xc, 0xd];

/** A byte of the course CPU (Level 13 ISA) → its instruction, from the disassembler. */
function decodeVariant(rng: Rng): DrillVariant {
  const op = DECODE_OPS[rng.int(0, DECODE_OPS.length - 1)]!;
  const b = (op << 4) | rng.int(0, 15);
  const text = (x: number) => disassembleAt([x & 0xff], 0).text;
  const answer = text(b);
  const wrong: string[] = [];
  const add = (x: number) => {
    const t = text(x);
    if (t !== answer && !wrong.includes(t) && !t.startsWith('.byte')) wrong.push(t);
  };
  add(((b & 0xf0) | ((b & 3) << 2) | ((b >> 2) & 3)) & 0xff); // RD and RS swapped
  add(b ^ 0x10); // the next opcode
  add(b ^ 0x04); // another RD
  while (wrong.length < 3) add((DECODE_OPS[rng.int(0, DECODE_OPS.length - 1)]! << 4) | (b & 15));
  const choices = [answer, ...wrong.slice(0, 3)];
  for (let i = choices.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [choices[i], choices[j]] = [choices[j]!, choices[i]!];
  }
  const bits = b.toString(2).padStart(8, '0');
  return {
    prompt: `Your CPU (the ISA of Level 13) reads the byte 0x${hex2(b)}. Which instruction is it?`,
    choices,
    answer: choices.indexOf(answer),
    explain: `0x${hex2(b)} = ${bits.slice(0, 4)} ${bits.slice(4, 6)} ${bits.slice(6)}: opcode ${hex2(op).slice(1)}, then RD and RS. It is ${answer}.`,
  };
}

const STATES = ['Strongly not taken', 'Weakly not taken', 'Weakly taken', 'Strongly taken'];

/** A 2-bit saturating counter: taken moves it up, not taken moves it down. */
function predictorVariant(rng: Rng): DrillVariant {
  let s = rng.int(0, 3);
  const start = STATES[s]!;
  const outcomes = Array.from({ length: rng.int(2, 3) }, () => rng.int(0, 1) === 1);
  for (const t of outcomes) s = t ? Math.min(3, s + 1) : Math.max(0, s - 1);
  const said = outcomes.map((t) => (t ? 'taken' : 'not taken')).join(', ');
  return {
    prompt: `A 2-bit predictor is "${start.toLowerCase()}". The branch is then ${said}. Which state is it in now?`,
    choices: STATES,
    answer: s,
    explain:
      'Taken moves the counter one step toward "strongly taken", not taken one step back. It stops at both ends.',
  };
}

/** Formats that make their own cases: no family and no width. */
export const OWN_FORMATS = {
  'latch-ff': latchFfVariant,
  hazard: hazardVariant,
  miss: missVariant,
  predictor: predictorVariant,
  decode: decodeVariant,
} as const;

/** A drill case of a format that makes its own cases, or of convert or flags at 8 bits. */
export function generatedVariant(format: string, seed: number): DrillVariant {
  const rng = createRng(seed);
  if (format === 'convert') return convertVariant(8, rng);
  if (format === 'flags') return flagsVariant(8, rng);
  return OWN_FORMATS[format as keyof typeof OWN_FORMATS](rng);
}

/** The variant of a drill card at a review. Null if the card is not a drill card of the bundle. */
export function drillVariant(card: Card, reviews: number): DrillVariant | null {
  const format = card.drill?.format;
  const own = OWN_FORMATS;
  if (format !== undefined && format in own)
    return own[format as keyof typeof own](createRng(drillSeed(card.id, reviews)));
  if (format === 'convert' && card.drill?.width)
    return convertVariant(card.drill.width, createRng(drillSeed(card.id, reviews)));
  if (format === 'flags' && card.drill?.width)
    return flagsVariant(card.drill.width, createRng(drillSeed(card.id, reviews)));
  const family = card.family;
  if (!family || !format || family.members.length === 0) return null;
  const rng = createRng(drillSeed(card.id, reviews));
  const member = family.members[rng.int(0, family.members.length - 1)]!;
  const outs = outputs(family, member.expr);
  const n = family.inputs.length;
  const bits = ['0', '1'];
  if (format === 'predict') {
    const row = rng.int(0, outs.length - 1);
    return {
      prompt: `${member.name}: ${assign(family.inputs, rowValues(row, n))}. What is the output?`,
      choices: bits,
      answer: outs[row]!,
      explain: member.rule,
    };
  }
  if (format === 'which') {
    return {
      prompt: 'Which part gives this truth table?',
      table: {
        inputs: [...family.inputs],
        rows: outs.map((out, row) => ({ values: rowValues(row, n), out })),
      },
      choices: family.members.map((m) => m.name),
      answer: family.members.indexOf(member),
      explain: member.rule,
    };
  }
  const hidden = rng.int(0, outs.length - 1);
  return {
    prompt: `${member.name}: find the output in the row with "?".`,
    table: {
      inputs: [...family.inputs],
      rows: outs.map((out, row) => ({
        values: rowValues(row, n),
        out: row === hidden ? null : out,
      })),
    },
    choices: bits,
    answer: outs[hidden]!,
    explain: member.rule,
  };
}

/**
 * The rating a review counts with. A drill answer that is wrong counts as Again (1), whatever
 * rating the event carries; a review with no answer keeps its rating.
 */
export function effectiveRating(
  card: Card | undefined,
  reviews: number,
  rating: 1 | 2 | 3 | 4,
  answer: number | undefined,
): 1 | 2 | 3 | 4 {
  if (!card?.drill || answer === undefined) return rating;
  const v = drillVariant(card, reviews);
  return v && v.answer === answer ? rating : 1;
}
