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
 * - flags: an addition or subtraction → the carry and overflow flags it sets.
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
  table?: { inputs: string[]; rows: DrillRow[] };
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

/** The variant of a drill card at a review. Null if the card is not a drill card of the bundle. */
export function drillVariant(card: Card, reviews: number): DrillVariant | null {
  const format = card.drill?.format;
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
