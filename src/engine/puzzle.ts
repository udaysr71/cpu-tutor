/**
 * TypeScript shape of a puzzle file. The JSON schema schemas/puzzle.schema.json is the
 * authority on what a valid file is; these types follow it.
 */
import type { PinDef } from './netlist.ts';
import type { PinValues } from './evaluate.ts';
import type { ProgramSpec } from './program.ts';
import type { Worksheet } from './worksheet.ts';

export type PuzzleType =
  | 'build'
  | 'optimize'
  | 'predict'
  | 'debug'
  | 'trace'
  | 'explain'
  | 'program'
  | 'boss'
  | 'worked'
  | 'lesson';

/** Puzzle types graded by running a circuit against test vectors. */
export const CIRCUIT_TYPES: readonly PuzzleType[] = ['build', 'optimize', 'debug', 'worked'];

/** One step of a worked example: text, input values to set, start-circuit parts to highlight. */
export interface WalkStep {
  text: string;
  inputs?: PinValues;
  parts?: string[];
}

export interface PuzzlePins {
  inputs: PinDef[];
  outputs: PinDef[];
}

export interface PuzzleVector {
  inputs: PinValues;
  expected: PinValues;
}

export interface PuzzleTests {
  mode: 'exhaustive' | 'vectors' | 'seeded_random' | 'clocked';
  /** Output assignments, for example "OUT = NOT(A OR B)". */
  expected?: string;
  /** Integer output formulas for bus pins (formula.ts), for example "OUT = signed(A, 4)". */
  formula?: string;
  /** Path of a netlist whose outputs are the expected outputs. */
  reference?: string;
  vectors?: PuzzleVector[];
  seed?: number;
  count?: number;
  edge_cases?: PinValues[];
  /**
   * Clocked tests only: the clock input pin. Then each row is one clock cycle: the clock falls,
   * the other inputs take the row's values, the clock rises, and the outputs are checked.
   * Rows do not name the clock pin.
   */
  clock?: string;
}

/** The author's reference result, for personal bests. */
export interface ReferenceMetrics {
  gates: number;
  depth: number;
}

export interface StarTargets {
  gates?: [number, number, number];
  depth?: [number, number, number];
  /** Program puzzles: bytes of the program, and cycles of all cases together. */
  bytes?: [number, number, number];
  cycles?: [number, number, number];
}

export interface Hint {
  cost: number;
  /** Set by the build when the world's price factor changed the cost: the price before. */
  was_cost?: number;
  text: string;
}

export interface MisconceptionRule {
  match: {
    truth_table_equals?: string;
    formula_equals?: string;
    circuit_equals?: string;
    program_equals?: string;
    /** Worksheets: a field holds this wrong value (the bundle keeps its hash in place of value). */
    field_equals?: { field: string; value?: string | number; hash?: string };
  };
  hint: string;
  error_type: string;
}

export interface WrongAnswer {
  circuit?: string;
  program?: string;
  /** Worksheets: wrong values for some fields. */
  answers?: Record<string, string | number>;
  expression?: string;
  why_wrong: string;
}

export interface Solution {
  cost: number;
  unlock_after: { hint: number; failed_runs: number };
  /** Circuit puzzles: the reference netlist. */
  circuit?: string;
  /** Program puzzles: the reference program file. */
  program?: string;
  steps: string[];
  why: string;
  gate_count_note?: string;
  wrong_answers: WrongAnswer[];
}

/** The fields the grader needs. A circuit puzzle and a boss section both have them. */
export interface GradeSpec {
  allowed_parts: string[];
  pins: PuzzlePins;
  tests: PuzzleTests;
  hidden_tests?: PuzzleVector[];
  stars?: StarTargets;
  misconceptions?: MisconceptionRule[];
  /** 1-bit outputs drawn as lamps beside the canvas while time steps (game designer review #24). */
  lamps?: { pin: string; color: 'red' | 'yellow' | 'green' }[];
}

/** A boss section is a circuit (GradeSpec fields) or a program (ProgramSpec fields). */
export interface BossSection extends Partial<GradeSpec>, Partial<ProgramSpec> {
  id: string;
  title: string;
  brief: string;
  /** Staged boss: start from the player's passed circuit of this earlier section. */
  start_from?: string;
  start_program?: string;
  /**
   * Clocked sections: after the boss is cleared, replay the player's circuit on these output pins,
   * one test step at a time (game designer review #6). Labels name values, such as an opcode.
   */
  replay?: {
    title: string;
    pins: string[];
    labels?: { pin: string; value: number; text: string }[];
  };
  worksheet?: Worksheet;
  /** Bundle only: gates and depth of the reference circuit (set by the content build). */
  reference_metrics?: ReferenceMetrics;
  hints: Hint[];
  solution: Solution;
  why_it_works?: string;
}

/** Another case of the same mastery question: same concept, different numbers or case. */
export interface MasteryVariant {
  question: string;
  choices: string[];
  answer: number;
}

export interface MasteryQuestion {
  id: string;
  question: string;
  choices: string[];
  answer: number;
  concept?: string;
  /** Other cases; attempt n shows case n mod (1 + variants), so a retry is not a re-read. */
  variants?: MasteryVariant[];
  /**
   * Right choice indexes of earlier wordings of this question. A submission saved before
   * variants existed (no `variants` in the event) is also right with one of these, so an old
   * save keeps its grade and its ledger when a question is fixed or its choices move.
   */
  was?: number[];
}

export interface Puzzle extends Partial<GradeSpec>, Partial<ProgramSpec> {
  id: string;
  content_version: number;
  world: number;
  level: string;
  type: PuzzleType;
  side_quest?: boolean;
  title: string;
  brief: string;
  concepts: string[];
  terms: string[];
  start_circuit?: string;
  /** Program puzzles: the program the player starts from. */
  start_program?: string;
  /** Trace puzzles: the fields to fill and their answer key. */
  worksheet?: Worksheet;
  /** Bundle only: gates and depth of the reference circuit (set by the content build). */
  reference_metrics?: ReferenceMetrics;
  /** Worked puzzles: the steps of the worked example. */
  walkthrough?: WalkStep[];
  hints: Hint[];
  solution?: Solution;
  answer_key?: Record<string, unknown>;
  sections?: BossSection[];
  mastery_check?: MasteryQuestion[];
  why_it_works?: string;
  real_world?: string;
  points: {
    /** First pass. For a boss: passing the mastery check after every section. */
    pass: number;
    /** Boss only: the first pass of each section. */
    section?: number;
    star?: number;
    no_fail?: number;
    no_paid_hint?: number;
    side_quest?: number;
  };
  cards?: string[];
  unlocks_part?: string;
  /** The tag on the puzzle's chip on the map, when the default (part or id tail) is too long. */
  chip_tag?: string;
  /** Puzzles to pass before this one opens. */
  requires?: string[];
  /**
   * Lessons only: the Markdown page to read (content/lessons/LXX.md). A lesson teaches every term
   * of its `terms` before the puzzles that use them, and its worksheet is a short self-check.
   */
  lesson?: string;
  /** Place among puzzles that open at the same time (lower first, default 0; ties by id). */
  order?: number;
}

/** True if a puzzle or boss section is graded as a program. */
export const isProgramUnit = (u: { program_tests?: unknown }): boolean =>
  u.program_tests !== undefined;

/** True if a puzzle or boss section is a worksheet. */
export const isWorksheetUnit = (u: { worksheet?: unknown }): boolean => u.worksheet !== undefined;
