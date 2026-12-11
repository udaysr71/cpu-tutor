/**
 * Progress derived from the event log: passed puzzles, stars, the parts bin, opened help, and
 * the points ledger. A pure function of the events and the content rules: the same log and
 * content version always give the same progress, balance and problems (CLAUDE.md rule 3).
 *
 * Points rules:
 * - game start: +start_points;
 * - first pass: +pass, +star for each star above the first, +no_fail if no failed run before,
 *   +no_paid_hint if no paid hint was opened, +side_quest for a side quest;
 * - a later pass with more stars: +star for each new star;
 * - hints and solutions cost their price, are bought in order, once, and only when affordable;
 * - hint guard: a paid hint after the first opens only after a failed run since the hint before
 *   it (or after a pass). An invalid run does not count;
 * - buying the worked solution adds the puzzle's cards to the deck at once (early review);
 * - a solution opens only after hint `unlock_after.hint` and `unlock_after.failed_runs` failed runs
 *   (runs that graded and failed; an invalid circuit is not a failed run);
 * - a first pass after the solution is "assisted": no points and at most 1 star, until a pass
 *   after "rebuild from blank", which earns +rebuild and removes the mark;
 * - review cards: see src/core/review.ts (+1 per review of a due card, capped per day). A known
 *   mistake in a run adds its error card to the deck (once).
 */
import { errorCardId, type Bundle, type Hint, type PublicPuzzle } from '../engine/index.ts';
import { packChip, type ChipEntry } from './chips.ts';
import type { GameEvent, PointsEvent, PointsReason } from './events.ts';
import { gradeMastery } from './mastery.ts';
import { effectiveRating } from './drill.ts';
import {
  isDue,
  newSchedule,
  REVIEW_DAILY_CAP,
  REVIEW_POINTS,
  SELF_RATED_DAILY_CAP,
  reviewDay,
  reviewed,
  type CardSchedule,
} from './review.ts';
import { migrateLog, renamed } from './migrate.ts';
import { sha256 } from './sha256.ts';

export type StoredAttempt = Extract<GameEvent, { type: 'attempt' }>;
export type StoredPoints = Extract<GameEvent, { type: 'points' }>;

export interface PuzzleProgress {
  passed: boolean;
  /** Best stars over all passing runs (0 if never passed). An assisted pass counts as 1 at most. */
  bestStars: number;
  /** Fewest NANDs over all passing runs. */
  bestGates: number | null;
  runs: number;
  /** Runs that graded the circuit and failed. */
  failedRuns: number;
  /**
   * Runs that could not grade the circuit (unwired pins, a loop, a part not allowed). They are
   * not failed runs: an empty canvas must not unlock the solution or cost the no-fail bonus.
   */
  invalidRuns: number;
  /** The newest attempt, to restore the canvas. */
  last: StoredAttempt | null;
  /** The newest passing attempt, the circuit that "pack as chip" saves. */
  lastPass: StoredAttempt | null;
  /** How many hints of the ladder are open (they open in order). */
  hintsOpened: number;
  /** Failed runs since the last hint opened (the hint guard). */
  failedSinceHint: number;
  /** How many of the open hints had a price. */
  paidHints: number;
  solutionOpened: boolean;
  /** Passed with the solution open and not rebuilt yet. Before the first pass: the pass will be assisted. */
  assisted: boolean;
  /** "Rebuild from blank" started; the next pass removes the assisted mark. */
  rebuilding: boolean;
  /** The player borrowed this puzzle's reference chip (chip_loaned). */
  loaned: boolean;
  /** Boss only: mastery check submissions that were graded, and the best score. */
  masteryRuns: number;
  masteryBest: number;
}

/** One entry the ledger must hold, from the rules. */
export interface LedgerEntry {
  cause: number;
  amount: number;
  reason: PointsReason;
  puzzle?: string;
  section?: string;
}

/** Economy settings that are not per puzzle (content/manifest.yaml). */
export interface Economy {
  start_points: number;
  rebuild: number;
}

/** What the economy needs from the content. */
export type PointsRules = Pick<Bundle, 'puzzles' | 'solution_salt'> & {
  economy: Economy;
  /** Known mistakes; a mistake's error card joins the deck the first time it shows. */
  errors?: Bundle['errors'];
  /** Renamed ids (content/migrations.yaml): old ids in the log count as the new ones. */
  renames?: Bundle['renames'];
  /** The cards: drill cards grade their answers (src/core/drill.ts). */
  cards?: Bundle['cards'];
  /** Hard concepts: their cards are scheduled for a higher retention. */
  review?: Pick<Bundle['review'], 'hard_concepts'>;
};

/** One accepted card review, with the rating it counts with (a wrong drill answer is Again). */
export interface ReviewRecord {
  seq: number;
  card: string;
  rating: 1 | 2 | 3 | 4;
}

export interface Progress {
  /** By puzzle id, or "<puzzle id>#<section id>" for a boss section. */
  puzzles: Record<string, PuzzleProgress>;
  /** The parts bin: packed chips by name. A newer pack of the same name replaces the older one. */
  chips: Record<string, ChipEntry>;
  /** Sum of the stored ledger entries. */
  balance: number;
  /** The entries the rules give for this log, in order. Empty without rules. */
  expected: LedgerEntry[];
  /** Seq of each purchase the rules did not allow (out of order, locked, or not affordable). */
  rejected: number[];
  /** Ledger entries that are missing, extra, different or break the hash chain. */
  ledgerProblems: string[];
  /** The review deck by card id, with each card's schedule. Empty without rules. */
  cards: Record<string, CardSchedule>;
  /** Reviews that earned points, by UTC day. */
  reviewsPaid: Record<string, number>;
  /** Every accepted card review, in log order. */
  reviews: ReviewRecord[];
  /** Puzzles a skip test passed over: not passed, in the level of a passed boss. Sorted. */
  skipped: string[];
  /** Bosses open early as a skip test (a puzzle of their level is open). Sorted. */
  earlyBosses: string[];
}

export const GENESIS_HASH = '0'.repeat(64);

export const EMPTY_PUZZLE_PROGRESS: PuzzleProgress = {
  passed: false,
  bestStars: 0,
  bestGates: null,
  runs: 0,
  failedRuns: 0,
  invalidRuns: 0,
  last: null,
  lastPass: null,
  hintsOpened: 0,
  failedSinceHint: 0,
  paidHints: 0,
  solutionOpened: false,
  assisted: false,
  rebuilding: false,
  loaned: false,
  masteryRuns: 0,
  masteryBest: 0,
};

/** Key of a puzzle or of one boss section in Progress.puzzles. */
export const unitKey = (puzzle: string, section?: string): string =>
  section === undefined ? puzzle : `${puzzle}#${section}`;

/** Hash of a ledger entry, chained to the entry before it. */
export function entryHash(prev: string, e: LedgerEntry): string {
  return sha256([prev, e.cause, e.reason, e.puzzle ?? '', e.section ?? '', e.amount].join('|'));
}

/** The help content of a puzzle or a boss section. */
function helpOf(
  rules: PointsRules | null,
  puzzle: string,
  section?: string,
): {
  puzzle: PublicPuzzle;
  hints: Hint[];
  solution: PublicPuzzle['solution'];
} | null {
  const p = rules?.puzzles.find((x) => x.id === puzzle);
  if (!p) return null;
  if (section === undefined) return { puzzle: p, hints: p.hints, solution: p.solution };
  const s = p.sections?.find((x) => x.id === section);
  return s ? { puzzle: p, hints: s.hints, solution: s.solution } : null;
}

export function deriveProgress(
  events: readonly GameEvent[],
  rules: PointsRules | null = null,
): Progress {
  const puzzles: Record<string, PuzzleProgress> = {};
  const chips: Record<string, ChipEntry> = {};
  const expected: LedgerEntry[] = [];
  const rejected: number[] = [];
  const stored: StoredPoints[] = [];
  let expectedBalance = 0;
  let started = false;
  const cards: Record<string, CardSchedule> = {};
  const reviewsPaid: Record<string, number> = {};
  const selfPaid: Record<string, number> = {};
  const reviews: ReviewRecord[] = [];
  /** A card of a puzzle with a hard concept is scheduled for a higher retention. */
  const hard = (puzzle: string) =>
    helpOf(rules, puzzle)?.puzzle.concepts.some((c) => rules?.review?.hard_concepts.includes(c)) ===
    true;
  /** A puzzle passed: its cards join the deck at the time of the event. */
  const addCards = (puzzle: string, at: string) => {
    for (const id of helpOf(rules, puzzle)?.puzzle.cards ?? [])
      cards[id] ??= newSchedule(id, puzzle, at, hard(puzzle));
  };

  const get = (key: string) => (puzzles[key] ??= { ...EMPTY_PUZZLE_PROGRESS });
  const earn = (
    cause: number,
    amount: number | undefined,
    reason: PointsReason,
    puzzle?: string,
    section?: string,
  ) => {
    if (!rules || !amount) return;
    const e: LedgerEntry = { cause, amount, reason };
    if (puzzle !== undefined) e.puzzle = puzzle;
    if (section !== undefined) e.section = section;
    expected.push(e);
    expectedBalance += amount;
  };

  for (const e of [...migrateLog([...events], rules?.renames)].sort((a, b) => a.seq - b.seq)) {
    switch (e.type) {
      case 'game_started':
        if (!started) earn(e.seq, rules?.economy.start_points, 'start');
        started = true;
        break;

      case 'points':
        stored.push(e);
        break;

      case 'chip_packed':
        chips[e.name] = packChip(e.name, e.puzzle, e.netlist);
        break;

      case 'chip_loaned': {
        const p = get(e.puzzle);
        const puzzle = helpOf(rules, e.puzzle)?.puzzle;
        const ok =
          rules === null ||
          (puzzle !== undefined &&
            puzzle.unlocks_part === e.name &&
            !p.passed &&
            chips[e.name] === undefined &&
            (loanReady(puzzle, p) || bossPassed(rules, puzzles, puzzle.level)));
        if (!ok) {
          rejected.push(e.seq);
          break;
        }
        chips[e.name] = { ...packChip(e.name, e.puzzle, e.netlist), loaner: true };
        p.loaned = true;
        break;
      }

      case 'hint_opened': {
        const p = get(unitKey(e.puzzle, e.section));
        const help = helpOf(rules, e.puzzle, e.section);
        const hint = help?.hints[e.hint];
        // A price change keeps old events valid: an event states its price, or paid the old one.
        const cost = e.cost ?? hint?.was_cost ?? hint?.cost ?? 0;
        const priceOk =
          hint !== undefined && (cost === hint.cost || (hint.was_cost ?? hint.cost) === cost);
        const ok =
          e.hint === p.hintsOpened &&
          (rules === null ||
            (priceOk && cost <= expectedBalance && !hintNeedsRun(p, e.hint, cost)));
        if (!ok) {
          rejected.push(e.seq);
          break;
        }
        p.hintsOpened++;
        p.failedSinceHint = 0;
        if (cost > 0) p.paidHints++;
        earn(e.seq, -cost, 'hint', e.puzzle, e.section);
        break;
      }

      case 'solution_opened': {
        const p = get(unitKey(e.puzzle, e.section));
        const sol = helpOf(rules, e.puzzle, e.section)?.solution;
        const ok =
          !p.solutionOpened &&
          (rules === null ||
            (sol !== undefined &&
              p.hintsOpened >= sol.unlock_after.hint &&
              p.failedRuns >= sol.unlock_after.failed_runs &&
              sol.cost <= expectedBalance));
        if (!ok) {
          rejected.push(e.seq);
          break;
        }
        p.solutionOpened = true;
        if (!p.passed) p.assisted = true;
        // Bottom-out help: the puzzle's cards come up for review early.
        addCards(e.puzzle, e.at);
        earn(e.seq, -(sol?.cost ?? 0), 'solution', e.puzzle, e.section);
        break;
      }

      case 'rebuild_started': {
        const p = get(unitKey(e.puzzle, e.section));
        if (p.assisted && p.passed) p.rebuilding = true;
        else rejected.push(e.seq);
        break;
      }

      case 'mastery_answered': {
        const boss = rules?.puzzles.find((x) => x.id === e.puzzle);
        const sections = boss?.sections ?? [];
        const ready =
          boss?.mastery_check !== undefined &&
          sections.every((s) => puzzles[unitKey(e.puzzle, s.id)]?.passed === true);
        if (!boss || !ready) {
          rejected.push(e.seq);
          break;
        }
        const p = get(e.puzzle);
        const r = gradeMastery(boss, rules!.solution_salt, e.answers, e.variants);
        p.masteryRuns++;
        p.masteryBest = Math.max(p.masteryBest, r.correct);
        if (r.passed && !p.passed) {
          p.passed = true;
          earn(e.seq, boss.points.pass, 'pass', e.puzzle);
          addCards(e.puzzle, e.at);
        }
        break;
      }

      case 'card_reviewed': {
        const s = cards[e.card];
        if (!s) {
          rejected.push(e.seq);
          break;
        }
        const day = reviewDay(e.at);
        const card = rules?.cards?.find((c) => c.id === e.card);
        const rating = effectiveRating(card, s.reviews, e.rating, e.answer);
        // Rule 2: a checked drill pays only when right; self-ratings pay up to a lower cap.
        const checked = card?.drill !== undefined && e.answer !== undefined;
        const evidence =
          e.points_rule !== 2 ||
          (checked ? rating >= 3 : (selfPaid[day] ?? 0) < SELF_RATED_DAILY_CAP);
        if (isDue(s, e.at) && evidence && (reviewsPaid[day] ?? 0) < REVIEW_DAILY_CAP) {
          reviewsPaid[day] = (reviewsPaid[day] ?? 0) + 1;
          if (e.points_rule === 2 && !checked) selfPaid[day] = (selfPaid[day] ?? 0) + 1;
          earn(e.seq, REVIEW_POINTS, 'review');
        }
        reviews.push({ seq: e.seq, card: e.card, rating });
        cards[e.card] = reviewed(s, rating, e.at, e.confidence);
        break;
      }

      case 'attempt': {
        const p = get(unitKey(e.puzzle, e.section));
        const pts = helpOf(rules, e.puzzle)?.puzzle.points;
        // A boss section earns `section` points; the boss's `pass` points come with the mastery check.
        const passPts = e.section === undefined ? pts?.pass : pts?.section;
        const sideQuest =
          e.section === undefined && helpOf(rules, e.puzzle)?.puzzle.side_quest === true;
        p.runs++;
        p.last = e;
        // A known mistake adds its error card the first time it shows.
        for (const type of e.errors ?? [])
          if (rules?.errors?.some((x) => x.id === type))
            cards[errorCardId(type)] ??= newSchedule(
              errorCardId(type),
              e.puzzle,
              e.at,
              hard(e.puzzle),
            );
        if (e.status === 'invalid') {
          p.invalidRuns++;
          break;
        }
        if (e.status !== 'pass') {
          p.failedRuns++;
          p.failedSinceHint++;
          break;
        }
        p.lastPass = e;
        if (e.gate_count !== null)
          p.bestGates = p.bestGates === null ? e.gate_count : Math.min(p.bestGates, e.gate_count);
        const star = pts?.star ?? 0;
        if (!p.passed) {
          p.passed = true;
          if (e.section === undefined) addCards(e.puzzle, e.at);
          if (p.assisted) {
            p.bestStars = Math.max(p.bestStars, Math.min(1, e.stars));
            break;
          }
          earn(e.seq, passPts, 'pass', e.puzzle, e.section);
          earn(e.seq, Math.max(0, e.stars - 1) * star, 'stars', e.puzzle, e.section);
          if (p.failedRuns === 0) earn(e.seq, pts?.no_fail, 'no_fail', e.puzzle, e.section);
          if (p.paidHints === 0)
            earn(e.seq, pts?.no_paid_hint, 'no_paid_hint', e.puzzle, e.section);
          if (sideQuest) earn(e.seq, pts?.side_quest, 'side_quest', e.puzzle, e.section);
          p.bestStars = e.stars;
          break;
        }
        if (p.assisted && p.rebuilding) {
          p.assisted = false;
          p.rebuilding = false;
          earn(e.seq, rules?.economy.rebuild, 'rebuild', e.puzzle, e.section);
        }
        const stars = p.assisted ? Math.min(1, e.stars) : e.stars;
        if (!p.assisted && stars > p.bestStars)
          earn(e.seq, (stars - Math.max(p.bestStars, 1)) * star, 'stars', e.puzzle, e.section);
        p.bestStars = Math.max(p.bestStars, stars);
        break;
      }
    }
  }

  // A passed boss shows the lowest stars of its sections (each section passed, so at least 1).
  for (const boss of rules?.puzzles ?? []) {
    const p = puzzles[boss.id];
    if (!boss.sections || !p?.passed) continue;
    p.bestStars = Math.min(
      ...boss.sections.map((s) => puzzles[unitKey(boss.id, s.id)]?.bestStars ?? 0),
    );
  }

  // Skip tests: a passed boss passes over the unpassed puzzles of its level.
  const skipped = (rules?.puzzles ?? [])
    .filter((p) => !p.sections && !puzzles[p.id]?.passed && bossPassed(rules, puzzles, p.level))
    .map((p) => p.id)
    .sort();
  const done = (id: string) =>
    puzzles[id]?.passed === true || puzzles[id]?.loaned === true || skipped.includes(id);
  const opens = (p: PublicPuzzle) => (p.requires ?? []).every(done);
  const earlyBosses = (rules?.puzzles ?? [])
    .filter(
      (b) =>
        b.sections !== undefined &&
        !opens(b) &&
        rules!.puzzles.some((p) => p.level === b.level && !p.sections && opens(p)),
    )
    .map((b) => b.id)
    .sort();

  // Check the stored ledger: the hash chain, and that it holds exactly the expected entries.
  const ledgerProblems: string[] = [];
  let prev = GENESIS_HASH;
  stored.forEach((s, i) => {
    const entry: LedgerEntry = { cause: s.cause, amount: s.amount, reason: s.reason };
    if (s.puzzle !== undefined) entry.puzzle = s.puzzle;
    if (s.section !== undefined) entry.section = s.section;
    if (s.prev !== prev || s.hash !== entryHash(prev, entry))
      ledgerProblems.push(`Ledger entry ${i + 1} (event ${s.seq}) breaks the hash chain.`);
    prev = s.hash;
    if (!rules) return;
    const want = expected[i];
    // The hash covers the stored id; the rules know the puzzle by its current id.
    if (entry.puzzle !== undefined) entry.puzzle = renamed(rules.renames?.puzzles, entry.puzzle);
    if (!want)
      ledgerProblems.push(`Ledger entry ${i + 1} (event ${s.seq}) is not earned by any event.`);
    else if (JSON.stringify(sortedEntry(want)) !== JSON.stringify(sortedEntry(entry)))
      ledgerProblems.push(
        `Ledger entry ${i + 1} (event ${s.seq}) is ${s.amount} for "${s.reason}"; the rules give ${want.amount} for "${want.reason}".`,
      );
  });
  if (rules && expected.length > stored.length)
    ledgerProblems.push(`${expected.length - stored.length} ledger entries are missing.`);

  return {
    puzzles,
    chips,
    balance: stored.reduce((sum, s) => sum + s.amount, 0),
    expected,
    rejected,
    ledgerProblems,
    cards,
    reviewsPaid,
    reviews,
    skipped,
    earlyBosses,
  };
}

/** True if the boss of this level is passed. */
function bossPassed(
  rules: PointsRules | null,
  puzzles: Record<string, PuzzleProgress>,
  level: string,
): boolean {
  return (rules?.puzzles ?? []).some(
    (b) => b.level === level && b.sections !== undefined && puzzles[b.id]?.passed === true,
  );
}

/** A stuck player may borrow the chip once the worked solution's unlock rule is met. */
function loanReady(
  puzzle: PublicPuzzle,
  p: Pick<PuzzleProgress, 'hintsOpened' | 'failedRuns'>,
): boolean {
  const u = puzzle.solution?.unlock_after;
  return u !== undefined && p.hintsOpened >= u.hint && p.failedRuns >= u.failed_runs;
}

/**
 * Why the loaner chip of a puzzle cannot be borrowed now, or null if it can. Only a puzzle that
 * unlocks a part has one.
 */
export function loanLock(puzzle: PublicPuzzle, progress: Progress): string | null {
  const name = puzzle.unlocks_part;
  if (!name || !puzzle.solution) return 'This puzzle has no chip to borrow.';
  const p = puzzleProgress(progress, puzzle.id);
  if (p.passed) return 'You passed this puzzle.';
  if (progress.chips[name]) return `The ${name} chip is in your parts bin.`;
  if (loanReady(puzzle, p) || progress.skipped.includes(puzzle.id)) return null;
  const u = puzzle.solution.unlock_after;
  return `To borrow: open hint ${u.hint}, and fail ${u.failed_runs} test runs (${p.failedRuns} of ${u.failed_runs}).`;
}

/** Skipped puzzles whose chip is not lent yet: a skip test lends them (in the app, at once). */
export function pendingSkipLoans(rules: PointsRules, progress: Progress): PublicPuzzle[] {
  return rules.puzzles.filter(
    (p) =>
      progress.skipped.includes(p.id) &&
      p.unlocks_part !== undefined &&
      p.solution !== undefined &&
      progress.chips[p.unlocks_part] === undefined,
  );
}

const sortedEntry = (e: LedgerEntry) => [e.cause, e.amount, e.reason, e.puzzle, e.section];

/**
 * The ledger events to append after the log `events`: the expected entries that are not stored
 * yet, chained to the last stored entry.
 */
export function pendingPoints(events: readonly GameEvent[], rules: PointsRules): PointsEvent[] {
  const progress = deriveProgress(events, rules);
  const stored = events.filter((e): e is StoredPoints => e.type === 'points');
  let prev = stored.length > 0 ? stored[stored.length - 1]!.hash : GENESIS_HASH;
  return progress.expected.slice(stored.length).map((entry) => {
    const hash = entryHash(prev, entry);
    const out: PointsEvent = { type: 'points', ...entry, prev, hash };
    prev = hash;
    return out;
  });
}

/**
 * The hint guard: true if hint `index` (with this price) must wait for a failed run. A paid hint
 * after the first needs a failed run since the hint before it, unless the unit has passed.
 */
export function hintNeedsRun(
  p: Pick<PuzzleProgress, 'passed' | 'failedSinceHint'>,
  index: number,
  cost: number,
): boolean {
  return cost > 0 && index > 0 && !p.passed && p.failedSinceHint === 0;
}

export function puzzleProgress(progress: Progress, id: string, section?: string): PuzzleProgress {
  return progress.puzzles[unitKey(id, section)] ?? EMPTY_PUZZLE_PROGRESS;
}

/**
 * A puzzle is open when every puzzle it requires is passed, lent (a loaner chip) or skipped.
 * A boss is also open early, as a skip test, once a puzzle of its level is open.
 */
/**
 * A lesson (id "LXX-lesson") counts as done when the player has passed any puzzle of its level or
 * a later one. Saves from before the lessons existed keep every unlock; a pure function of the log.
 */
function lessonPassedOver(id: string, progress: Progress): boolean {
  if (!/^L\d\d-lesson$/.test(id)) return false;
  const level = id.slice(0, 3);
  return Object.entries(progress.puzzles).some(
    ([key, p]) => p.passed && !key.endsWith('-lesson') && key.slice(0, 3) >= level,
  );
}

export function isOpen(puzzle: Pick<PublicPuzzle, 'id' | 'requires'>, progress: Progress): boolean {
  const done = (r: string) =>
    progress.puzzles[r]?.passed === true ||
    progress.puzzles[r]?.loaned === true ||
    progress.skipped.includes(r) ||
    lessonPassedOver(r, progress);
  return (puzzle.requires ?? []).every(done) || progress.earlyBosses.includes(puzzle.id);
}

/** True if the puzzle's newest passed circuit is not yet the chip in the parts bin. */
export function canPack(
  puzzle: Pick<PublicPuzzle, 'id' | 'unlocks_part'>,
  progress: Progress,
): boolean {
  const p = progress.puzzles[puzzle.id];
  if (!puzzle.unlocks_part || !p?.lastPass?.netlist) return false;
  const chip = progress.chips[puzzle.unlocks_part];
  if (!chip || chip.puzzle !== puzzle.id) return true;
  const latest = packChip(puzzle.unlocks_part, puzzle.id, p.lastPass.netlist);
  return JSON.stringify(chip.def) !== JSON.stringify(latest.def);
}

/** Why the solution is still locked, or null if it can be bought now. */
export function solutionLock(
  puzzle: PublicPuzzle,
  progress: Progress,
  section?: string,
): string | null {
  const help = helpOf(
    { puzzles: [puzzle], solution_salt: '', economy: { start_points: 0, rebuild: 0 } },
    puzzle.id,
    section,
  );
  const sol = help?.solution;
  if (!sol) return 'This puzzle has no worked solution.';
  const p = puzzleProgress(progress, puzzle.id, section);
  if (p.solutionOpened) return null;
  // Name only the next step, not the whole rule (accessibility review, cognitive load).
  if (p.hintsOpened < sol.unlock_after.hint)
    return `Open hint ${sol.unlock_after.hint} first to unlock the solution.`;
  const left = sol.unlock_after.failed_runs - p.failedRuns;
  if (left > 0)
    return `Fail ${left} more test ${left === 1 ? 'run' : 'runs'} to unlock the solution.`;
  if (progress.balance < sol.cost)
    return `It costs ${sol.cost} points. You have ${progress.balance}.`;
  return null;
}
