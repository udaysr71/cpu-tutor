import { describe, expect, it } from 'vitest';
import { drillVariant } from '../../src/core/drill.ts';
import type { Card } from '../../src/engine/index.ts';

const card = (format: 'latch-ff' | 'hazard' | 'miss' | 'predictor'): Card =>
  ({ id: `T-${format}`, type: 'drill', front: format, drill: { format } }) as Card;

describe('drill formats of the later worlds', () => {
  it('makes the same case for the same review, and a valid answer', () => {
    for (const f of ['latch-ff', 'hazard', 'miss', 'predictor'] as const)
      for (let r = 0; r < 40; r++) {
        const v = drillVariant(card(f), r)!;
        expect(v).toEqual(drillVariant(card(f), r));
        expect(v.answer).toBeGreaterThanOrEqual(0);
        expect(v.answer).toBeLessThan(v.choices.length);
      }
  });

  it('latch or flip-flop: the answer gives the Q column', () => {
    for (let r = 0; r < 40; r++) {
      const v = drillVariant(card('latch-ff'), r)!;
      let q = 0;
      let prev = 0;
      for (const row of v.table!.rows) {
        const [clk, d] = row.values;
        if (v.answer === 0 ? clk === 1 : clk === 1 && prev === 0) q = d!;
        prev = clk!;
        expect(row.out).toBe(q);
      }
    }
  });

  it('hazard: the answer follows from the registers', () => {
    for (let r = 0; r < 60; r++) {
      const v = drillVariant(card('hazard'), r)!;
      const [, d1, a1, b1, d2, a2, b2] = v.prompt
        .match(/I1: R(\d) = R(\d) \S+ R(\d)\. I2: R(\d) = R(\d) \S+ R(\d)\./)!
        .map(Number);
      const kinds = [
        (a2 === d1 || b2 === d1) && 'RAW',
        (d2 === a1 || d2 === b1) && 'WAR',
        d2 === d1 && 'WAW',
      ].filter(Boolean);
      expect(v.choices[v.answer]).toBe(kinds[0] ?? 'None');
      expect(kinds.length).toBeLessThanOrEqual(1);
    }
  });

  it('miss: the answer follows from a 4-line direct-mapped cache', () => {
    for (let r = 0; r < 60; r++) {
      const v = drillVariant(card('miss'), r)!;
      const [a, b, c] = [...v.prompt.matchAll(/0x([0-9A-F]{2})/g)].map((m) => parseInt(m[1]!, 16));
      const lines = new Map<number, number>();
      const seen = new Set<number>();
      let kind = '';
      for (const x of [a!, b!, c!]) {
        const block = x >> 2;
        const index = block & 3;
        kind =
          lines.get(index) === block
            ? 'Hit'
            : seen.has(block)
              ? 'Conflict miss'
              : 'Compulsory miss';
        lines.set(index, block);
        seen.add(block);
      }
      expect(v.choices[v.answer]).toBe(kind);
    }
  });
});

describe('daily rotation', async () => {
  const { dailyKind, dailyQuestions, quizRight, DAILY_KINDS } =
    await import('../../src/core/daily.ts');
  it('offers only the kinds of the opened worlds, the same for a date', () => {
    expect(dailyKind('2026-12-10', [])).toBe('build');
    const kinds = new Set<string>();
    for (let d = 1; d <= 28; d++) {
      const date = `2026-02-${String(d).padStart(2, '0')}`;
      const k = dailyKind(date, [1, 2, 3]);
      expect(k).toBe(dailyKind(date, [1, 2, 3]));
      expect(DAILY_KINDS.find((x) => x.kind === k)!.world).toBeLessThanOrEqual(3);
      kinds.add(k);
    }
    expect(kinds.size).toBeGreaterThan(2);
  });
  it('grades a quiz day from its answers', () => {
    const qs = dailyQuestions('2026-12-10', 'decode');
    expect(
      quizRight(
        '2026-12-10',
        'decode',
        qs.map((q) => q.answer),
      ),
    ).toBe(true);
    expect(
      quizRight(
        '2026-12-10',
        'decode',
        qs.map((q) => (q.answer + 1) % 4),
      ),
    ).toBe(false);
  });
});
