/**
 * The daily puzzle: one 3-input function per
 * day, seeded by the local date. This is the one place where the date picks content (CLAUDE.md
 * rule 3). The date is stored in each daily_attempt event, so every result comes from the log.
 * No points: a player can change the device clock, and points must not be farmed (rule 7).
 */
import type { GradeSpec } from '../engine/index.ts';
import type { GameEvent } from './events.ts';
import type { Progress } from './progress.ts';
import { createRng, hashString } from './rng.ts';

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
      runs: 0,
      passed: false,
      bestGates: null,
      bestDepth: null,
    };
    d.runs++;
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
