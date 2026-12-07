import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/core/events.ts';
import { currentStreak, streakOf, streakReachedAt } from '../../src/core/streak.ts';
import { rankOf, RANKS, xpOf } from '../../src/core/xp.ts';

let seq = 0;
const review = (day: string): GameEvent =>
  ({
    type: 'card_reviewed',
    card: 'c',
    rating: 3,
    at: `${day}T10:00:00.000Z`,
    seq: ++seq,
  }) as GameEvent;
const rules = { puzzles: [], solution_salt: 's' };

describe('review streak', () => {
  it('counts days in a row, and a gap with no freeze starts again', () => {
    const s = streakOf(
      [
        review('2026-01-01'),
        review('2026-01-01'),
        review('2026-01-02'),
        review('2026-01-03'),
        review('2026-01-05'),
      ],
      rules,
    );
    expect(s).toEqual({ length: 1, longest: 3, lastDay: '2026-01-05', freezes: 0 });
    expect(currentStreak(s, '2026-01-05')).toBe(1);
    expect(currentStreak(s, '2026-01-06')).toBe(1);
    expect(currentStreak(s, '2026-01-07')).toBe(0);
  });

  it('gives the seq of the first review on the day the streak reaches a length', () => {
    seq = 0;
    const log = ['2026-02-01', '2026-02-02', '2026-02-03'].map(review);
    expect(streakReachedAt(log, rules, 3)).toBe(3);
    expect(streakReachedAt(log, rules, 4)).toBeNull();
  });
});

describe('XP and ranks', () => {
  it('counts earned points without the start points and the spends', () => {
    const expected = [
      { cause: 1, amount: 55, reason: 'start' as const },
      { cause: 2, amount: 10, reason: 'pass' as const },
      { cause: 3, amount: -5, reason: 'hint' as const },
      { cause: 4, amount: 5, reason: 'stars' as const },
    ];
    expect(xpOf({ expected })).toBe(15);
    expect(rankOf(0).name).toBe('Switch');
    expect(rankOf(RANKS[1]!.xp)).toEqual({ name: 'Gate', xp: RANKS[1]!.xp, next: RANKS[2] });
    expect(rankOf(99999).next).toBeNull();
  });
});
