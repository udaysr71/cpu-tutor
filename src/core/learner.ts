/**
 * The local learner model: mastery per
 * concept, weak areas, what to practise next, the error log and high-confidence errors. A pure
 * function of the event log and the content (CLAUDE.md rule 3), so the same history always gives
 * the same model.
 *
 * Mastery of a concept is a Bayesian knowledge tracing (BKT) estimate with fixed parameters
 * (BKT below). The log is read in order; each observation of a concept updates it with a score
 * from 0 (wrong) to 1 (right):
 * - the first failed run of a puzzle unit (a puzzle or a boss section): 0;
 * - the first pass of a unit: first-try success × hint depth. Runs: no failed run 1, one 0.75,
 *   more 0.5. Deepest hint opened before the pass: none 1, hint 1 0.9, hint 2 0.7, hint 3 or
 *   more 0.5. The worked solution opened: 0;
 * - a passed rebuild of an assisted unit: 1;
 * - a card review, with the rating it counts with: Again 0, Hard 0.5, Good and Easy 1; a
 *   self-rated review moves the estimate half as far as a checked drill answer;
 * - each question of an accepted mastery check: right 1, wrong 0 (the question's own concept,
 *   or every concept of the boss).
 * A unit, a card and a boss count for each concept their puzzle names. A worksheet whose fields
 * name concepts counts for those concepts only.
 */
import type { Bundle, PublicPuzzle } from '../engine/index.ts';
import type { GameEvent } from './events.ts';
import { answeredRight } from './mastery.ts';
import { isOpen, unitKey, type Progress } from './progress.ts';

/** Observations a concept needs before it can count as weak. */
export const MIN_EVIDENCE = 2;

/** Fixed BKT parameters: start, learn (per observation), guess and slip. */
export const BKT = { init: 0.1, learn: 0.1, guess: 0.2, slip: 0.1 } as const;
export const WEAK_BELOW = 0.6;
/** Score of a card rating: Again, Hard, Good, Easy. */
export const RATING_SCORE: Record<number, number> = { 1: 0, 2: 0.5, 3: 1, 4: 1 };
/** Score factor of the runs before a first pass: index = failed runs (capped at 2). */
export const RUN_FACTOR = [1, 0.75, 0.5] as const;
/** Score factor of the deepest hint opened before a first pass: index = hints opened (capped at 3). */
export const HINT_FACTOR = [1, 0.9, 0.7, 0.5] as const;

/** One BKT step: the estimate after an observation with a score from 0 to 1. */
export function bktUpdate(p: number, score: number): number {
  const { learn, guess, slip } = BKT;
  const right = (p * (1 - slip)) / (p * (1 - slip) + (1 - p) * guess);
  const wrong = (p * slip) / (p * slip + (1 - p) * (1 - guess));
  const post = score * right + (1 - score) * wrong;
  return post + (1 - post) * learn;
}

export interface ConceptMastery {
  concept: string;
  /** 0–1. */
  mastery: number;
  /** Number of observations. */
  evidence: number;
}

/** A weak concept and the puzzles that teach it (open or passed), in play order. */
export interface PractiseItem {
  concept: string;
  puzzles: string[];
}

export interface ErrorLogEntry {
  /** The misconception's error type, from the puzzle file. */
  type: string;
  count: number;
  /** Seq of the newest run that showed it. */
  last: number;
  /** Puzzles where it showed, sorted. */
  puzzles: string[];
}

export interface Learner {
  /** Every concept with evidence, sorted by concept id. */
  mastery: ConceptMastery[];
  /** Concepts with evidence and mastery below WEAK_BELOW, lowest first. */
  weak: string[];
  /** For each weak concept, the puzzles to practise it with. */
  practise: PractiseItem[];
  /** Newest first. */
  errors: ErrorLogEntry[];
  /** Cards whose newest Again came with confidence 4–5 and is not cleared yet, by id. */
  confidentErrors: string[];
}

type LearnerRules = Pick<Bundle, 'puzzles' | 'solution_salt'> & Partial<Pick<Bundle, 'cards'>>;

/** Weight of a self-rated review (not a checked drill answer): ratings are optimistic. */
export const SELF_RATED_WEIGHT = 0.5;

export function deriveLearner(
  events: readonly GameEvent[],
  progress: Progress,
  rules: LearnerRules,
): Learner {
  const byId = new Map<string, PublicPuzzle>(rules.puzzles.map((p) => [p.id, p]));
  const est = new Map<string, { p: number; n: number }>();
  /** `weight` below 1 moves the estimate only part of the way (a self-rated review). */
  const observe = (concepts: readonly string[], score: number, weight = 1) => {
    for (const c of concepts) {
      const m = est.get(c) ?? { p: BKT.init, n: 0 };
      const p = m.p + weight * (bktUpdate(m.p, score) - m.p);
      est.set(c, { p, n: m.n + 1 });
    }
  };
  const conceptsOf = (puzzle: string) => byId.get(puzzle)?.concepts ?? [];
  /** A worksheet whose fields name concepts is evidence for those only (learning review #26). */
  const unitConcepts = (puzzle: string, section: string | undefined) => {
    const p = byId.get(puzzle);
    const sheet =
      section === undefined ? p?.worksheet : p?.sections?.find((s) => s.id === section)?.worksheet;
    const named = [
      ...new Set((sheet?.fields ?? []).flatMap((f) => (f.concept ? [f.concept] : []))),
    ];
    return named.length > 0 ? named : conceptsOf(puzzle);
  };
  const drillCard = (id: string) => rules.cards?.find((c) => c.id === id)?.drill !== undefined;

  const rejected = new Set(progress.rejected);
  const reviewBySeq = new Map(progress.reviews.map((r) => [r.seq, r]));
  /** Per unit: failed runs and the deepest hint before the first pass, the solution, a rebuild. */
  const units = new Map<
    string,
    { fails: number; hints: number; solution: boolean; passed: boolean; rebuilding: boolean }
  >();
  const unit = (key: string) => {
    let u = units.get(key);
    if (!u) {
      u = { fails: 0, hints: 0, solution: false, passed: false, rebuilding: false };
      units.set(key, u);
    }
    return u;
  };
  const errorMap = new Map<string, ErrorLogEntry>();
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    if (rejected.has(e.seq)) continue;
    switch (e.type) {
      case 'hint_opened': {
        const u = unit(unitKey(e.puzzle, e.section));
        if (!u.passed) u.hints = Math.max(u.hints, e.hint + 1);
        break;
      }
      case 'solution_opened':
        unit(unitKey(e.puzzle, e.section)).solution = true;
        break;
      case 'rebuild_started':
        unit(unitKey(e.puzzle, e.section)).rebuilding = true;
        break;
      case 'attempt': {
        for (const type of e.errors ?? []) {
          const x = errorMap.get(type) ?? { type, count: 0, last: 0, puzzles: [] };
          x.count++;
          x.last = e.seq;
          if (!x.puzzles.includes(e.puzzle)) x.puzzles = [...x.puzzles, e.puzzle].sort();
          errorMap.set(type, x);
        }
        if (e.status === 'invalid') break;
        const u = unit(unitKey(e.puzzle, e.section));
        if (e.status === 'pass' && u.rebuilding) {
          u.rebuilding = false;
          observe(conceptsOf(e.puzzle), 1);
        }
        if (u.passed) break;
        if (e.status === 'fail') {
          if (u.fails === 0) observe(unitConcepts(e.puzzle, e.section), 0);
          u.fails++;
          break;
        }
        u.passed = true;
        const score = u.solution
          ? 0
          : RUN_FACTOR[Math.min(u.fails, 2)]! * HINT_FACTOR[Math.min(u.hints, 3)]!;
        observe(unitConcepts(e.puzzle, e.section), score);
        break;
      }
      case 'card_reviewed': {
        const r = reviewBySeq.get(e.seq);
        const s = progress.cards[e.card];
        // A checked drill answer counts in full; a self-rating counts half (learning review #20).
        const checked = drillCard(e.card) && e.answer !== undefined;
        if (r && s)
          observe(conceptsOf(s.puzzle), RATING_SCORE[r.rating]!, checked ? 1 : SELF_RATED_WEIGHT);
        break;
      }
      case 'mastery_answered': {
        const boss = byId.get(e.puzzle);
        (boss?.mastery_check ?? []).forEach((q, i) => {
          const right = answeredRight(
            rules.solution_salt,
            e.puzzle,
            q,
            e.variants,
            i,
            e.answers[i],
          );
          observe(q.concept ? [q.concept] : boss!.concepts, right ? 1 : 0);
        });
        break;
      }
    }
  }

  const mastery = [...est.entries()]
    .map(([concept, m]) => ({ concept, mastery: m.p, evidence: m.n }))
    .sort((a, b) => (a.concept < b.concept ? -1 : 1));
  // A concept seen fewer than MIN_EVIDENCE times is new, not weak: one clean pass leaves it
  // below WEAK_BELOW, and "next to practise" must not name what the learner just passed.
  const weak = mastery
    .filter((m) => m.mastery < WEAK_BELOW && m.evidence >= MIN_EVIDENCE)
    .sort((a, b) => a.mastery - b.mastery || (a.concept < b.concept ? -1 : 1))
    .map((m) => m.concept);
  const practise = weak.map((concept) => ({
    concept,
    puzzles: rules.puzzles
      .filter(
        (p) =>
          p.type !== 'lesson' &&
          p.concepts.includes(concept) &&
          (isOpen(p, progress) || progress.puzzles[p.id]?.passed === true),
      )
      .map((p) => p.id),
  }));
  return {
    mastery,
    weak,
    practise,
    errors: [...errorMap.values()].sort((a, b) => b.last - a.last),
    confidentErrors: Object.values(progress.cards)
      .filter((s) => s.confidentError)
      .map((s) => s.card)
      .sort(),
  };
}

/** Puzzles that teach a weak concept: their due cards come first in the review queue. */
export const weakPuzzles = (learner: Learner): Set<string> =>
  new Set(learner.practise.flatMap((x) => x.puzzles));
