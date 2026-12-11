/**
 * The progress event log. Progress is append-only: every player action is one event. Derived
 * values (passed puzzles, stars, the parts bin, the points balance) are computed from the log by
 * src/core/progress.ts and never stored on their own (CLAUDE.md, "Data rules").
 *
 * `seq` orders events (1, 2, 3, …). `at` is the wall-clock time, stored only: no result may
 * depend on it (CLAUDE.md rule 3).
 */
import type { Netlist } from '../engine/index.ts';

/** The first event of a profile. Earns the starting points. */
export interface GameStartedEvent {
  type: 'game_started';
}

/**
 * The player opens a puzzle for the first time. Recorded once per puzzle, for "time to pass" in
 * the stats. It changes no progress and no points.
 */
export interface PuzzleOpenedEvent {
  type: 'puzzle_opened';
  puzzle: string;
}

/** One test run of a puzzle circuit (or of one boss section). The grade fields are the engine's report. */
export interface AttemptEvent {
  type: 'attempt';
  puzzle: string;
  section?: string;
  content_version: number;
  status: 'pass' | 'fail' | 'invalid';
  /** Stars from the grader, before any cap (an assisted pass gets at most 1). */
  stars: number;
  gate_count: number | null;
  depth: number | null;
  /** The circuit that was tested, with its chip library, so the run can be graded again. */
  netlist?: Netlist;
  /** Program puzzles: the program text that was tested (in place of a netlist). */
  program?: string;
  /** Worksheets: the answers that were checked, by field id. */
  answers?: Record<string, string>;
  /** The editor layout (parts, positions, wires), to restore the canvas. Plain JSON. */
  layout?: unknown;
  /** Error types of the misconceptions the grader matched (the error log, src/core/learner.ts). */
  errors?: string[];
}

/** A passed circuit saved as a chip for the parts bin. */
export interface ChipPackedEvent {
  type: 'chip_packed';
  puzzle: string;
  /** The chip name, from the puzzle's unlocks_part. */
  name: string;
  netlist: Netlist;
}

/**
 * The player borrows the reference chip of a puzzle (a loaner chip): when stuck (the worked
 * solution could be bought), or for a puzzle that a skip test passed over. No stars, no points.
 */
export interface ChipLoanedEvent {
  type: 'chip_loaned';
  puzzle: string;
  /** The chip name, from the puzzle's unlocks_part. */
  name: string;
  /** The reference circuit. */
  netlist: Netlist;
}

/** The player opens a hint. `hint` is its index in the ladder: 0 = hint 1. */
export interface HintOpenedEvent {
  type: 'hint_opened';
  puzzle: string;
  section?: string;
  hint: number;
  /** The price paid. Older events have none: they paid the hint's `was_cost` (or its cost). */
  cost?: number;
}

/** The player buys the worked solution. */
export interface SolutionOpenedEvent {
  type: 'solution_opened';
  puzzle: string;
  section?: string;
}

/**
 * The player submits the boss mastery check: one choice index per question, in question order.
 * Graded by src/core/mastery.ts when the progress is derived.
 */
export interface MasteryAnsweredEvent {
  type: 'mastery_answered';
  puzzle: string;
  answers: number[];
  /** Which case of each question was shown (src/core/mastery.ts). Missing: the base cases. */
  variants?: number[];
}

/** The player clears the canvas to rebuild an assisted puzzle without help. */
export interface RebuildStartedEvent {
  type: 'rebuild_started';
  puzzle: string;
  section?: string;
}

/**
 * The player rates one review card (src/core/review.ts). Ratings follow FSRS:
 * 1 = again, 2 = hard, 3 = good, 4 = easy.
 */
export interface CardReviewedEvent {
  type: 'card_reviewed';
  card: string;
  rating: 1 | 2 | 3 | 4;
  /** How sure the player was before the answer showed: 1 = guess, 5 = certain. */
  confidence?: 1 | 2 | 3 | 4 | 5;
  /** A drill card: the index of the choice the player picked. A wrong pick counts as Again. */
  answer?: number;
  /** 2: the review point follows evidence (src/core/review.ts). Missing: the first rule. */
  points_rule?: 2;
}

/**
 * One test run of the daily puzzle (src/core/daily.ts). `date` is the local date the puzzle was
 * made for (YYYY-MM-DD): it picks the function. No points.
 */
export interface DailyAttemptEvent {
  type: 'daily_attempt';
  date: string;
  /** A quiz day (src/core/daily.ts): its kind and the choices picked. Missing: a build day. */
  kind?: string;
  answers?: number[];
  status: 'pass' | 'fail' | 'invalid';
  gate_count: number | null;
  depth: number | null;
  /** The circuit that was tested, with its chip library. A quiz day has none. */
  netlist?: Netlist;
  /** The editor layout, to restore the canvas. Plain JSON. */
  layout?: unknown;
}

export type PointsReason =
  | 'start'
  | 'pass'
  | 'stars'
  | 'no_fail'
  | 'no_paid_hint'
  | 'side_quest'
  | 'rebuild'
  | 'review'
  | 'hint'
  | 'solution';

/**
 * One points ledger entry: an earn (+) or a spend (−) with its reason. `cause` is the seq of the
 * event that earned or spent the points. `hash` chains each entry to the one before it.
 */
export interface PointsEvent {
  type: 'points';
  amount: number;
  reason: PointsReason;
  puzzle?: string;
  section?: string;
  cause: number;
  /** Hash of the entry before (64 zeros for the first entry). */
  prev: string;
  hash: string;
}

/** A note in the player's notebook, on a puzzle or a Codex term. The newest note of a key counts. */
export interface NoteWrittenEvent {
  type: 'note_written';
  /** "puzzle:<id>" or "term:<term>". */
  key: string;
  text: string;
}

export type EventPayload =
  | GameStartedEvent
  | PuzzleOpenedEvent
  | AttemptEvent
  | ChipPackedEvent
  | ChipLoanedEvent
  | HintOpenedEvent
  | SolutionOpenedEvent
  | RebuildStartedEvent
  | MasteryAnsweredEvent
  | CardReviewedEvent
  | DailyAttemptEvent
  | NoteWrittenEvent
  | PointsEvent;

export type GameEvent = EventPayload & {
  /** Position in the log, from 1. */
  seq: number;
  /** ISO 8601 time the event was recorded. Stored only. */
  at: string;
};

export const EVENT_TYPES: readonly EventPayload['type'][] = [
  'game_started',
  'puzzle_opened',
  'attempt',
  'chip_packed',
  'chip_loaned',
  'hint_opened',
  'solution_opened',
  'rebuild_started',
  'mastery_answered',
  'card_reviewed',
  'daily_attempt',
  'note_written',
  'points',
];

/** The notebook: the newest text of each note key (an empty text deletes the note). */
export function notesOf(events: readonly GameEvent[]): Record<string, string> {
  const notes = new Map<string, string>();
  for (const e of events)
    if (e.type === 'note_written') {
      if (e.text.trim() === '') notes.delete(e.key);
      else notes.set(e.key, e.text);
    }
  return Object.fromEntries(notes);
}
