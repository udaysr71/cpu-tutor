/**
 * A playable unit: a circuit puzzle, or one section of a boss. The workbench, the help panel and
 * the result panel work on a unit, so a boss section plays like a small puzzle.
 */
import type {
  GradeSpec,
  Hint,
  PublicPuzzle,
  PublicSection,
  PublicSolution,
} from '../../engine/index.ts';

export interface Unit {
  puzzle: PublicPuzzle;
  /** The boss section id, or undefined for a whole puzzle. */
  section?: string;
  title: string;
  brief: string;
  hints: Hint[];
  solution?: PublicSolution;
  why_it_works?: string;
  /** Points for one star above the first. */
  star: number;
  /** Key for the workbench and the solution file: "id" or "id--section". */
  lockId: string;
}

type SpecSource = Partial<
  Pick<
    PublicSection,
    'allowed_parts' | 'pins' | 'tests' | 'hidden_tests' | 'stars' | 'misconceptions' | 'lamps'
  >
>;

/** The grade spec of a circuit puzzle (build, optimize, debug) or of a boss section. */
export function specOf(p: SpecSource): GradeSpec | null {
  if (!p.allowed_parts || !p.pins || !p.tests) return null;
  const spec: GradeSpec = { allowed_parts: p.allowed_parts, pins: p.pins, tests: p.tests };
  if (p.hidden_tests) spec.hidden_tests = p.hidden_tests;
  if (p.stars) spec.stars = p.stars;
  if (p.misconceptions) spec.misconceptions = p.misconceptions;
  if (p.lamps) spec.lamps = p.lamps;
  return spec;
}

/** The unit for a puzzle, or for one of its boss sections. Null if the section does not exist. */
export function unitOf(puzzle: PublicPuzzle, section?: string): Unit | null {
  const star = puzzle.points.star ?? 0;
  if (section === undefined) {
    const u: Unit = {
      puzzle,
      title: puzzle.title,
      brief: puzzle.brief,
      hints: puzzle.hints,
      star,
      lockId: puzzle.id,
    };
    if (puzzle.solution) u.solution = puzzle.solution;
    if (puzzle.why_it_works) u.why_it_works = puzzle.why_it_works;
    return u;
  }
  const s = puzzle.sections?.find((x) => x.id === section);
  if (!s) return null;
  const u: Unit = {
    puzzle,
    section,
    title: s.title,
    brief: s.brief,
    hints: s.hints,
    solution: s.solution,
    star,
    lockId: `${puzzle.id}--${section}`,
  };
  if (s.why_it_works) u.why_it_works = s.why_it_works;
  return u;
}

/** The grade spec of a unit: the section's for a boss section, else the puzzle's. */
export function unitSpec(u: Unit): GradeSpec | null {
  if (u.section === undefined) return specOf(u.puzzle);
  return specOf(u.puzzle.sections?.find((s) => s.id === u.section) ?? {});
}
