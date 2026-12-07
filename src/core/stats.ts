/**
 * Local stats for playtests. A pure function of the
 * event log and the content. Holds no personal data: only puzzle ids, counts, points and times
 * between the player's own events.
 */
import type { Bundle } from '../engine/index.ts';
import type { GameEvent, PointsReason } from './events.ts';
import { deriveLearner } from './learner.ts';
import { gradeMastery } from './mastery.ts';
import { deriveProgress, puzzleProgress, unitKey } from './progress.ts';

export const STATS_FORMAT = 'cpu-tutor/stats';
/** 2: adds `learner`. */
export const STATS_VERSION = 2;

export interface PuzzleStats {
  id: string;
  /** Boss sections have their own row, after the boss row. */
  section?: string;
  world: number;
  level: string;
  started: boolean;
  runs: number;
  failed_runs: number;
  /** Runs that could not grade the circuit (for example, a pin with no wire). */
  invalid_runs: number;
  hints_opened: number;
  paid_hints: number;
  solution_opened: boolean;
  passed: boolean;
  stars: number;
  best_gates: number | null;
  assisted: boolean;
  /**
   * Seconds from the first event of the puzzle (normally puzzle_opened) to its first pass. Stored
   * times; for stats only.
   */
  seconds_to_pass: number | null;
  /** Boss row only. */
  mastery_runs?: number;
  mastery_best?: number;
}

export interface Stats {
  format: typeof STATS_FORMAT;
  version: typeof STATS_VERSION;
  content_version: number;
  events: number;
  points: {
    balance: number;
    earned: number;
    spent: number;
    by_reason: Partial<Record<PointsReason, number>>;
    ledger_ok: boolean;
  };
  /** Review cards: cards in the deck, reviews done, and how each rating was used (1 again … 4 easy). */
  reviews: { deck: number; done: number; ratings: Record<'1' | '2' | '3' | '4', number> };
  /** The learner model (src/core/learner.ts): mastery per concept (2 decimals), weak areas, error counts. */
  learner: {
    mastery: Record<string, number>;
    weak: string[];
    errors: Record<string, number>;
    confident_errors: number;
  };
  puzzles: PuzzleStats[];
}

export function computeStats(events: readonly GameEvent[], bundle: Bundle): Stats {
  const progress = deriveProgress(events, bundle);
  const learner = deriveLearner(events, progress, bundle);
  const rejected = new Set(progress.rejected);
  const ordered = [...events].sort((a, b) => a.seq - b.seq);
  const firstAt = new Map<string, string>();
  const passAt = new Map<string, string>();
  const byReason: Partial<Record<PointsReason, number>> = {};
  let earned = 0;
  let spent = 0;
  const ratings = { '1': 0, '2': 0, '3': 0, '4': 0 };
  for (const e of ordered) {
    if (e.type === 'card_reviewed') {
      if (!rejected.has(e.seq)) ratings[String(e.rating) as keyof typeof ratings]++;
      continue;
    }
    if (e.type === 'points') {
      byReason[e.reason] = (byReason[e.reason] ?? 0) + e.amount;
      if (e.amount > 0) earned += e.amount;
      else spent -= e.amount;
      continue;
    }
    if (!('puzzle' in e)) continue;
    const key = unitKey(e.puzzle, 'section' in e ? e.section : undefined);
    for (const k of new Set([e.puzzle, key])) if (!firstAt.has(k)) firstAt.set(k, e.at);
    if (e.type === 'attempt' && e.status === 'pass' && !passAt.has(key)) passAt.set(key, e.at);
    if (e.type === 'mastery_answered' && !passAt.has(e.puzzle) && !rejected.has(e.seq)) {
      const boss = bundle.puzzles.find((x) => x.id === e.puzzle);
      if (boss && gradeMastery(boss, bundle.solution_salt, e.answers).passed)
        passAt.set(e.puzzle, e.at);
    }
  }
  const seconds = (from?: string, to?: string) => {
    if (!from || !to) return null;
    const ms = Date.parse(to) - Date.parse(from);
    return Number.isFinite(ms) ? Math.round(ms / 1000) : null;
  };
  return {
    format: STATS_FORMAT,
    version: STATS_VERSION,
    content_version: bundle.content_version,
    events: events.length,
    points: {
      balance: progress.balance,
      earned,
      spent,
      by_reason: byReason,
      ledger_ok: progress.ledgerProblems.length === 0,
    },
    reviews: {
      deck: Object.keys(progress.cards).length,
      done: ratings['1'] + ratings['2'] + ratings['3'] + ratings['4'],
      ratings,
    },
    learner: {
      mastery: Object.fromEntries(
        learner.mastery.map((m) => [m.concept, Math.round(m.mastery * 100) / 100]),
      ),
      weak: learner.weak,
      errors: Object.fromEntries(
        [...learner.errors]
          .sort((a, b) => (a.type < b.type ? -1 : 1))
          .map((x) => [x.type, x.count]),
      ),
      confident_errors: learner.confidentErrors.length,
    },
    puzzles: bundle.puzzles.flatMap((p) =>
      [undefined, ...(p.sections ?? []).map((s) => s.id)].map((section): PuzzleStats => {
        const pp = puzzleProgress(progress, p.id, section);
        const key = unitKey(p.id, section);
        const row: PuzzleStats = {
          id: p.id,
          world: p.world,
          level: p.level,
          started: firstAt.has(key),
          runs: pp.runs,
          failed_runs: pp.failedRuns,
          invalid_runs: pp.invalidRuns,
          hints_opened: pp.hintsOpened,
          paid_hints: pp.paidHints,
          solution_opened: pp.solutionOpened,
          passed: pp.passed,
          stars: pp.bestStars,
          best_gates: pp.bestGates,
          assisted: pp.assisted,
          seconds_to_pass: seconds(firstAt.get(key), passAt.get(key)),
        };
        if (section !== undefined) row.section = section;
        if (section === undefined && p.mastery_check) {
          row.mastery_runs = pp.masteryRuns;
          row.mastery_best = pp.masteryBest;
        }
        return row;
      }),
    ),
  };
}
