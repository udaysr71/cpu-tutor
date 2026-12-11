/**
 * The daily puzzle, seeded by the local date. This is the one place where the date picks content
 * (CLAUDE.md rule 3). The date is stored in each daily_attempt event, so every result comes from
 * the log. No points: a player can change the device clock, and points must not be farmed (rule 7).
 *
 * The format rotates over the worlds the player has opened (learning review #10, game designer
 * review #23): a 3-input truth table to build (World 1), or three questions of one kind: number
 * formats or flags (World 2), latch or flip-flop (World 3), decode a byte (World 5), hazards,
 * cache misses or a branch predictor (World 6).
 */
import type { Bundle, GradeSpec } from '../engine/index.ts';
import { generatedVariant, type DrillVariant } from './drill.ts';
import type { GameEvent } from './events.ts';
import type { Progress } from './progress.ts';
import { createRng, hashString } from './rng.ts';

/** The kinds of daily puzzle, and the world that opens each. */
export const DAILY_KINDS: readonly { kind: string; world: number; title: string }[] = [
  { kind: 'build', world: 1, title: 'Build a 3-input function' },
  { kind: 'convert', world: 2, title: 'Number formats' },
  { kind: 'flags', world: 2, title: 'Carry or overflow?' },
  { kind: 'latch-ff', world: 3, title: 'Latch or flip-flop?' },
  { kind: 'decode', world: 5, title: 'Decode a byte' },
  { kind: 'hazard', world: 6, title: 'RAW, WAR or WAW?' },
  { kind: 'miss', world: 6, title: 'Hit or miss?' },
  { kind: 'predictor', world: 6, title: 'Branch predictor states' },
];
/** Questions in a quiz day. */
export const DAILY_QUESTIONS = 3;

/** Worlds in which the player has passed a puzzle. */
export function openedWorlds(bundle: Pick<Bundle, 'puzzles'>, progress: Progress): number[] {
  return [
    ...new Set(
      bundle.puzzles.filter((p) => progress.puzzles[p.id]?.passed === true).map((p) => p.world),
    ),
  ].sort((a, b) => a - b);
}

/** The kind of a date's daily puzzle, from the kinds of the opened worlds. */
export function dailyKind(date: string, worlds: readonly number[]): string {
  const kinds = DAILY_KINDS.filter((k) => k.world === 1 || worlds.includes(k.world));
  const rng = createRng(hashString(`daily-kind:${date}`));
  return kinds[rng.int(0, kinds.length - 1)]!.kind;
}

/** True when every question of a quiz day is answered right. */
export function quizRight(date: string, kind: string, answers: readonly number[]): boolean {
  if (!DAILY_KINDS.some((k) => k.kind === kind && k.kind !== 'build')) return false;
  return dailyQuestions(date, kind).every((q, i) => answers[i] === q.answer);
}

/** The questions of a quiz day. */
export function dailyQuestions(date: string, kind: string): DrillVariant[] {
  return Array.from({ length: DAILY_QUESTIONS }, (_, i) =>
    generatedVariant(kind, hashString(`daily:${date}:${kind}#${i}`)),
  );
}

export const DAILY_INPUTS = ['A', 'B', 'C'] as const;
export const DAILY_OUTPUT = 'OUT';

/** The local date of a time as YYYY-MM-DD. */
export function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const isDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** True if every input changes the output in some row. */
function usesAll(table: number): boolean {
  return [4, 2, 1].every((bit) => {
    for (let row = 0; row < 8; row++)
      if (((table >> row) & 1) !== ((table >> (row ^ bit)) & 1)) return true;
    return false;
  });
}

/**
 * The function of a date as an 8-bit truth table: bit r is the output for row r, where
 * row = A·4 + B·2 + C. Every input matters, so no day is a plain 2-input gate.
 */
export function dailyTable(date: string): number {
  const rng = createRng(hashString(`daily:${date}`));
  for (;;) {
    const t = rng.int(1, 254);
    if (usesAll(t)) return t;
  }
}

/** The table as an expression (sum of products) for the grader. */
export function tableExpression(table: number): string {
  const terms: string[] = [];
  for (let row = 0; row < 8; row++) {
    if (((table >> row) & 1) === 0) continue;
    terms.push(
      '(' +
        DAILY_INPUTS.map((name, i) => ((row >> (2 - i)) & 1 ? name : `NOT ${name}`)).join(' AND ') +
        ')',
    );
  }
  return `${DAILY_OUTPUT} = ${terms.join(' OR ')}`;
}

/** The grade spec of a date: every row is tested; NAND and the given chips are allowed. */
export function dailySpec(date: string, chips: readonly string[]): GradeSpec {
  const pin = (name: string) => ({ name, width: 1 });
  return {
    allowed_parts: ['NAND', ...chips],
    pins: { inputs: DAILY_INPUTS.map(pin), outputs: [pin(DAILY_OUTPUT)] },
    tests: { mode: 'exhaustive', expected: tableExpression(dailyTable(date)) },
  };
}

export interface DailyDay {
  date: string;
  /** 'build', or the kind of a quiz day. */
  kind: string;
  runs: number;
  passed: boolean;
  /** Fewest gates of a passing run (NAND gates, chips counted by their insides). */
  bestGates: number | null;
  /** Shortest slowest path of a passing run with the fewest gates. */
  bestDepth: number | null;
}

/** The daily history from the log: one entry per date with a run, newest date first. */
export function dailyHistory(events: readonly GameEvent[]): DailyDay[] {
  const days = new Map<string, DailyDay>();
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    if (e.type !== 'daily_attempt') continue;
    const d = days.get(e.date) ?? {
      date: e.date,
      kind: e.kind ?? 'build',
      runs: 0,
      passed: false,
      bestGates: null,
      bestDepth: null,
    };
    d.runs++;
    // A quiz day is graded from its answers again, so the result comes from the log.
    if (e.kind !== undefined && e.kind !== 'build') {
      if (quizRight(e.date, e.kind, e.answers ?? [])) d.passed = true;
      days.set(e.date, d);
      continue;
    }
    if (e.status === 'pass' && e.gate_count !== null) {
      d.passed = true;
      const better =
        d.bestGates === null ||
        e.gate_count < d.bestGates ||
        (e.gate_count === d.bestGates && (e.depth ?? Infinity) < (d.bestDepth ?? Infinity));
      if (better) {
        d.bestGates = e.gate_count;
        d.bestDepth = e.depth;
      }
    }
    days.set(e.date, d);
  }
  return [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** True when every puzzle the daily puzzle requires has passed. */
export const dailyOpen = (requires: readonly string[], progress: Progress): boolean =>
  requires.every((id) => progress.puzzles[id]?.passed === true);
