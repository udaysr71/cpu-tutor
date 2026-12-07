/**
 * The review streak: days in a row with at least one card
 * review (daily review, not daily play). Each finished level (a passed boss) earns one streak
 * freeze; a day with no review uses a freeze instead of ending the streak. No shame: a broken
 * streak simply starts again.
 *
 * Days are the UTC review days of the stored times (src/core/review.ts). The longest streak is a
 * pure function of the log; the current streak also needs today's date, and only the display
 * uses it.
 */
import type { Bundle } from '../engine/index.ts';
import type { GameEvent } from './events.ts';
import { gradeMastery } from './mastery.ts';
import { reviewDay } from './review.ts';

const DAY_MS = 86_400_000;
const dayIndex = (day: string) => Math.round(Date.parse(`${day}T00:00:00.000Z`) / DAY_MS);

export interface Streak {
  /** Days in the streak that ends on the last review day. */
  length: number;
  /** The longest streak in the log. */
  longest: number;
  /** The last day with a review, or null. */
  lastDay: string | null;
  /** Freezes earned and not used yet. */
  freezes: number;
}

export function streakOf(
  events: readonly GameEvent[],
  rules: Pick<Bundle, 'puzzles' | 'solution_salt'>,
): Streak {
  return walk(events, rules, Infinity).streak;
}

/** Seq of the first review on the day the streak first reached `days`, or null. */
export function streakReachedAt(
  events: readonly GameEvent[],
  rules: Pick<Bundle, 'puzzles' | 'solution_salt'>,
  days: number,
): number | null {
  return walk(events, rules, days).reachedAt;
}

function walk(
  events: readonly GameEvent[],
  rules: Pick<Bundle, 'puzzles' | 'solution_salt'>,
  target: number,
): { streak: Streak; reachedAt: number | null } {
  const reviewDays = new Set<number>();
  const firstSeq = new Map<number, number>();
  const freezeDays: number[] = [];
  const passed = new Set<string>();
  for (const e of events) {
    if (e.type === 'card_reviewed') {
      const d = dayIndex(reviewDay(e.at));
      reviewDays.add(d);
      if (!firstSeq.has(d)) firstSeq.set(d, e.seq);
    }
    if (e.type === 'mastery_answered' && !passed.has(e.puzzle)) {
      const boss = rules.puzzles.find((p) => p.id === e.puzzle);
      if (boss && gradeMastery(boss, rules.solution_salt, e.answers).passed) {
        passed.add(e.puzzle);
        freezeDays.push(dayIndex(reviewDay(e.at)));
      }
    }
  }
  const days = [...reviewDays].sort((a, b) => a - b);
  let length = 0;
  let longest = 0;
  let used = 0;
  let prev: number | null = null;
  let reachedAt: number | null = null;
  for (const d of days) {
    if (prev === null) length = 1;
    else {
      const gap = d - prev - 1;
      const earned = freezeDays.filter((f) => f <= d).length;
      if (gap === 0) length++;
      else if (gap <= earned - used) {
        used += gap;
        length++;
      } else length = 1;
    }
    longest = Math.max(longest, length);
    if (reachedAt === null && length >= target) reachedAt = firstSeq.get(d)!;
    prev = d;
  }
  const last = days.at(-1);
  return {
    streak: {
      length,
      longest,
      lastDay: last === undefined ? null : new Date(last * DAY_MS).toISOString().slice(0, 10),
      freezes: freezeDays.length - used,
    },
    reachedAt,
  };
}

/** The streak as of today: it still counts if the missed days since the last review fit the freezes. */
export function currentStreak(s: Streak, today: string): number {
  if (s.lastDay === null) return 0;
  const gap = dayIndex(today) - dayIndex(s.lastDay) - 1;
  return gap <= Math.max(0, s.freezes) ? s.length : 0;
}
