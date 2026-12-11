/**
 * The content bundle the app loads (public/content/bundle.json), written by scripts/build-content.ts.
 * Types only, so both the build script and the app can use them.
 */
import type { Achievement, Card, CodexEntry, ErrorEntry, ReviewSettings } from './cards.ts';
import type { Netlist } from './netlist.ts';
import type { BossSection, MasteryQuestion, MasteryVariant, Puzzle, Solution } from './puzzle.ts';
import type { PublicWorksheet } from './worksheet.ts';

export const BUNDLE_FORMAT = 'cpu-tutor/content-bundle';
/**
 * 2: mastery questions carry `answer_hash` in place of `answer`. 3: `codex` and `errors`.
 * 4: `renames`. 5: `achievements`. 6: `review`, and drill cards with their `family`.
 * 7: `programs`, and program puzzles. 8: `guide`. 9: lessons inside puzzles; no `guide`.
 */
export const BUNDLE_VERSION = 9;

/** Old id → current id, chains resolved (content/migrations.yaml). */
export interface Renames {
  puzzles: Record<string, string>;
  cards: Record<string, string>;
}

/** One entry of content/migrations.yaml. */
export interface MigrationEntry {
  content_version: number;
  puzzles?: Record<string, string>;
  cards?: Record<string, string>;
}

/** The part of a solution the bundle keeps: its price and unlock rule. The rest stays locked. */
export interface PublicSolution {
  cost: number;
  unlock_after: Solution['unlock_after'];
}

/**
 * A mastery question as shipped: the answer is a hash (src/core/mastery.ts), so the right choice
 * is not plain text in the bundle. A speed bump, not security.
 */
export type PublicMasteryVariant = Omit<MasteryVariant, 'answer'> & { answer_hash: string };
export type PublicMasteryQuestion = Omit<MasteryQuestion, 'answer' | 'variants' | 'was'> & {
  answer_hash: string;
  variants?: PublicMasteryVariant[];
  /** Hashes of the earlier right choices (MasteryQuestion.was), for saves from before. */
  was_hashes?: string[];
};

/** A boss section as shipped. */
export type PublicSection = Omit<BossSection, 'solution' | 'worksheet'> & {
  solution: PublicSolution;
  worksheet?: PublicWorksheet;
};

/**
 * A lesson as shipped. The body is a small Markdown: "## " headings, paragraphs, "- " lists,
 * **bold**, `code`, [[term]] (a Codex term), {{puzzle-id}} (a link to a puzzle) and, on a line of
 * its own, ![alt text](diagrams/name.svg) (a drawn figure, whose SVG is in `diagrams`).
 */
export interface PublicLesson {
  body: string;
  /** The sources the lesson is based on, as full references. */
  sources: string[];
  /** Checked SVG markup of each diagram the body names, by path. */
  diagrams: Record<string, string>;
}

/** A puzzle as shipped: the solution keeps only its price and unlock rule. */
export type PublicPuzzle = Omit<
  Puzzle,
  'solution' | 'sections' | 'mastery_check' | 'worksheet' | 'lesson'
> & {
  lesson?: PublicLesson;
  /**
   * Lesson sections that this puzzle uses first (learning review #1): shown on a "Before you
   * start" page when the puzzle opens. `titles` are their headings.
   */
  before?: PublicLesson & { titles: string[] };
  solution?: PublicSolution;
  worksheet?: PublicWorksheet;
  sections?: PublicSection[];
  mastery_check?: PublicMasteryQuestion[];
};

export interface Bundle {
  format: typeof BUNDLE_FORMAT;
  version: typeof BUNDLE_VERSION;
  content_version: number;
  /** Mixed into each solution key (src/core/scramble.ts). Not a secret. */
  solution_salt: string;
  /** Economy settings that are not per puzzle. */
  economy: { start_points: number; rebuild: number; hint_price_by_world?: Record<string, number> };
  /** In play order: each puzzle after the puzzles it requires; ties by id. */
  puzzles: PublicPuzzle[];
  /** Sorted by id. The authored cards and one error card per known mistake (id "err-<type>"). */
  cards: Card[];
  /** The Codex, sorted by term (case ignored). */
  codex: CodexEntry[];
  /** Known mistakes, sorted by id. */
  errors: ErrorEntry[];
  /** Achievements, in content order. */
  achievements: Achievement[];
  /** Review settings: hard concepts and the daily puzzle (families are inside drill cards). */
  review: Pick<ReviewSettings, 'hard_concepts' | 'daily'>;
  /** Renamed puzzle and card ids, so old saves still load. */
  renames: Renames;
  /** Netlists the app needs at run time: test references, misconception circuits, debug start circuits. */
  netlists: Record<string, Netlist>;
  /** Program texts the app needs at run time: start programs and misconception programs. */
  programs: Record<string, string>;
}

/** The part of a solution that stays locked until the player unlocks it. */
export interface LockedSolution {
  circuit?: Netlist;
  /** Program puzzles: the reference program text. */
  program?: string;
  /** Worksheets: the right answers, by field id. */
  answers?: Record<string, string>;
  steps: string[];
  why: string;
  gate_count_note?: string;
  wrong_answers: {
    circuit?: Netlist;
    program?: string;
    answers?: Record<string, string | number>;
    expression?: string;
    why_wrong: string;
  }[];
}

/** One file in content/solutions/: a LockedSolution as scrambled JSON (src/core/scramble.ts). */
export interface SolutionFile {
  /** Puzzle id, or "<puzzle id>--<section id>" for a boss section. */
  id: string;
  content_version: number;
  data: string;
}
