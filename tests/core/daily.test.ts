import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  dailyHistory,
  dailyOpen,
  dailySpec,
  dailyTable,
  localDate,
  tableExpression,
} from '../../src/core/daily.ts';
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import { deriveProgress } from '../../src/core/progress.ts';
import {
  expectedFromAssignments,
  grade,
  type Netlist,
  type Part,
  type Wire,
} from '../../src/engine/index.ts';
import { exportSave, parseSave } from '../../src/storage/index.ts';
import { buildContent, loadContent } from '../../scripts/lib/content.ts';
import { recordWithPoints } from '../../scripts/lib/economy.ts';

const bundle = buildContent(
  loadContent(fileURLToPath(new URL('../../content', import.meta.url))),
).bundle;

/** A NAND-only sum-of-products circuit for a 3-input table, for the grading test. */
function sopNetlist(table: number): Netlist {
  const parts: Part[] = [];
  const wires: Wire[] = [];
  let n = 0;
  const nand = (a: string, b: string): string => {
    const id = `n${++n}`;
    parts.push({ id, type: 'NAND' });
    wires.push({ from: a, to: `${id}.a` }, { from: b, to: `${id}.b` });
    return `${id}.out`;
  };
  const not = (x: string) => nand(x, x);
  const inv = { A: not('A'), B: not('B'), C: not('C') };
  // Each minterm as its complement: NAND(AND(x, y), z).
  const terms: string[] = [];
  for (let row = 0; row < 8; row++) {
    if (((table >> row) & 1) === 0) continue;
    const lit = (name: 'A' | 'B' | 'C', bit: number) => ((row >> bit) & 1 ? name : inv[name]);
    terms.push(nand(not(nand(lit('A', 2), lit('B', 1))), lit('C', 0)));
  }
  // OR of the terms: NAND of their complements, two at a time.
  let acc = terms[0]!;
  let accIsComplement = true;
  for (const t of terms.slice(1)) {
    acc = nand(accIsComplement ? acc : not(acc), t);
    accIsComplement = false;
  }
  const out = accIsComplement ? not(acc) : acc;
  wires.push({ from: out, to: 'OUT' });
  return {
    format: 'cpu-tutor/netlist',
    version: 1,
    name: 'daily',
    inputs: ['A', 'B', 'C'].map((name) => ({ name, width: 1 })),
    outputs: [{ name: 'OUT', width: 1 }],
    parts,
    wires,
  };
}

describe('daily puzzle', () => {
  it('gives one fixed function per date, and every input matters', () => {
    const dates = Array.from({ length: 60 }, (_, i) => localDate(new Date(2026, 11, 1 + i)));
    expect(dates[0]).toBe('2026-12-01');
    expect(dates[31]).toBe('2027-01-01');
    const tables = dates.map(dailyTable);
    expect(dates.map(dailyTable)).toEqual(tables);
    expect(new Set(tables).size).toBeGreaterThan(40);
    for (const t of tables) {
      expect(t).toBeGreaterThan(0);
      expect(t).toBeLessThan(255);
      for (const bit of [4, 2, 1]) {
        const matters = [0, 1, 2, 3, 4, 5, 6, 7].some(
          (r) => ((t >> r) & 1) !== ((t >> (r ^ bit)) & 1),
        );
        expect(matters).toBe(true);
      }
    }
  });

  it('writes the table as an expression the engine agrees with', () => {
    for (const t of [1, 0b10010110, 0b11101000, 254]) {
      const f = expectedFromAssignments(tableExpression(t));
      for (let row = 0; row < 8; row++) {
        const out = f({ A: (row >> 2) & 1, B: (row >> 1) & 1, C: row & 1 }).OUT;
        expect(out).toBe((t >> row) & 1);
      }
    }
  });

  it('grades with the engine: the right circuit passes and gives its gate count', () => {
    const date = '2026-12-06';
    const spec = dailySpec(date, ['XOR']);
    expect(spec.allowed_parts).toEqual(['NAND', 'XOR']);
    const right = grade(spec, sopNetlist(dailyTable(date)), { netlists: {} });
    expect(right.status).toBe('pass');
    expect(right.gateCount).toBeGreaterThan(0);
    const wrong = grade(spec, sopNetlist(dailyTable(date) ^ 1), { netlists: {} });
    expect(wrong.status).toBe('fail');
  });

  it('keeps a history of bests by date, and opens after its required puzzles', () => {
    const net = sopNetlist(1);
    const run = (date: string, status: 'pass' | 'fail', gates: number, depth = 3) =>
      ({
        type: 'daily_attempt',
        date,
        status,
        gate_count: gates,
        depth,
        netlist: net,
      }) as EventPayload;
    let log: GameEvent[] = [];
    for (const p of [
      { type: 'game_started' } as EventPayload,
      run('2026-12-05', 'pass', 12),
      run('2026-12-06', 'fail', 3),
      run('2026-12-06', 'pass', 9, 5),
      run('2026-12-06', 'pass', 9, 4),
      run('2026-12-06', 'pass', 11, 2),
    ])
      log = recordWithPoints(log, p, bundle, '2026-12-06T10:00:00.000Z');
    expect(dailyHistory(log)).toEqual([
      { date: '2026-12-06', kind: 'build', runs: 4, passed: true, bestGates: 9, bestDepth: 4 },
      { date: '2026-12-05', kind: 'build', runs: 1, passed: true, bestGates: 12, bestDepth: 3 },
    ]);
    // No points for the daily puzzle.
    const progress = deriveProgress(log, bundle);
    expect(progress.balance).toBe(bundle.economy.start_points);
    expect(progress.ledgerProblems).toEqual([]);
    expect(dailyOpen(bundle.review.daily.requires, progress)).toBe(false);
    // Save round trip; a bad date is rejected.
    const text = exportSave(log, bundle.content_version);
    expect(exportSave(parseSave(text, bundle.content_version).events, bundle.content_version)).toBe(
      text,
    );
    expect(() =>
      parseSave(text.replace('"2026-12-05"', '"5 Dec"'), bundle.content_version),
    ).toThrow(/date/);
  });
});
