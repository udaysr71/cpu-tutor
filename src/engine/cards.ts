/** Review cards, as written in content/cards/<level>.yaml (schema: schemas/cards.schema.json). */

export type CardType =
  | 'definition'
  | 'why'
  | 'predict'
  | 'truth-table'
  | 'which-component'
  | 'compare'
  | 'cloze'
  /** A drill card: a new seeded variant at each review (src/core/drill.ts). */
  | 'drill'
  /** An error card, built from content/errors.yaml. */
  | 'error';

/**
 * How a drill card asks: inputs → output, truth table → which member, a missing row, or a
 * number in one format → the same bits in another (convert; no family). latch-ff, hazard, miss
 * and predictor make their own cases (learning review #8: look-alikes of the later worlds).
 */
export type DrillFormat =
  | 'predict'
  | 'which'
  | 'row'
  | 'convert'
  | 'flags'
  | 'latch-ff'
  | 'hazard'
  | 'miss'
  | 'predictor'
  | 'decode';

/** One member of a look-alike family (content/review.yaml). */
export interface DrillMember {
  name: string;
  /** A 1-bit expression of the family's inputs (src/engine/expr.ts). */
  expr: string;
  /** One STE-80 sentence: the rule that gives the answer. */
  rule: string;
}

/** A look-alike family: members with the same inputs and different truth tables. */
export interface DrillFamily {
  id: string;
  inputs: string[];
  members: DrillMember[];
}

export interface Card {
  id: string;
  type: CardType;
  /** The question. For a drill card: its title. */
  front: string;
  /** The answer. A drill card has none: each variant makes its own. */
  back?: string;
  tags?: string[];
  /**
   * A drill card, as written: the family id, the format and maybe a subset of members. A
   * convert card has no family; it names the bus width instead.
   */
  drill?: { family?: string; format: DrillFormat; members?: string[]; width?: number };
  /** In the bundle: the drill card's family, with only the members the card names. */
  family?: DrillFamily;
}

/** content/review.yaml (schema: schemas/review.schema.json). */
export interface ReviewSettings {
  /** Cards of puzzles with one of these concepts are scheduled for a higher retention. */
  hard_concepts: string[];
  /** The daily puzzle: it opens when these puzzles pass; its brief and one tip (STE-80). */
  daily: { requires: string[]; brief: string; tip: string };
  families: DrillFamily[];
}

export interface CardFile {
  level: string;
  cards: Card[];
}

/** One Codex entry (content/codex.yaml, schema: schemas/codex.schema.json). */
export interface CodexEntry {
  term: string;
  /** The level of the first puzzle that names the term. */
  level: string;
  /** One sentence (STE-80). */
  definition: string;
}

/** One known mistake (content/errors.yaml, schema: schemas/errors.schema.json). */
export interface ErrorEntry {
  /** The misconception error_type. */
  id: string;
  /** Short name for the error log. */
  name: string;
  /** The error card. */
  front: string;
  back: string;
}

/** Id of the error card of an error type. */
export const errorCardId = (errorType: string): string => `err-${errorType}`;

/** The review card of a known mistake. */
export const errorCard = (e: ErrorEntry): Card => ({
  id: errorCardId(e.id),
  type: 'error',
  front: e.front,
  back: e.back,
  tags: ['error', e.id],
});

/**
 * The rule of an achievement (content/achievements.yaml; src/core/achievements.ts decides it).
 * "Help" means a paid hint or the worked solution.
 */
export type AchievementRule =
  /** Pass a puzzle (or one boss section), within gate and depth limits, and maybe with no help. */
  | {
      kind: 'pass';
      puzzle: string;
      section?: string;
      max_gates?: number;
      max_depth?: number;
      /** At least this many stars (programs: their bytes and cycles targets). */
      min_stars?: number;
      no_help?: boolean;
    }
  /** Pass a boss with no help in any of its sections. */
  | { kind: 'boss_clean'; puzzle: string }
  /** Pass every boss of a world with no help in any of their sections. */
  | { kind: 'world_clean'; world: number }
  /** Pass every puzzle of a level with no help. */
  | { kind: 'level_clean'; level: string }
  /** Get 3 stars on every puzzle of a level (each section of its boss). */
  | { kind: 'level_stars'; level: string }
  /** Pass a puzzle on the run right after a failed run. */
  | { kind: 'fixed_next_run' }
  /** Review a card at least `days` days after the review before it. */
  | { kind: 'review_gap'; days: number }
  /** Keep a review streak of `days` days in a row (src/core/streak.ts). */
  | { kind: 'review_streak'; days: number }
  /** Pass a rebuild of an assisted puzzle. */
  | { kind: 'rebuild' }
  /** Pass a boss as a skip test: before every puzzle of its level is passed. */
  | { kind: 'skip_test' }
  /** Make this known mistake in a run. */
  | { kind: 'mistake'; error_type: string }
  /** Make this many different known mistakes. */
  | { kind: 'mistakes'; count: number };

export interface Achievement {
  /** Kebab case, stable (saves do not store it; it is derived). */
  id: string;
  name: string;
  /** One STE-80 sentence: what to do (or, for a secret one, what happened). */
  text: string;
  /** Hidden until earned: the "glorious failure" ones. */
  secret?: boolean;
  rule: AchievementRule;
}
