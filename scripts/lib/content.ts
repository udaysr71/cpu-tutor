/**
 * Content loading, checking and bundling. Used by scripts/build-content.ts and scripts/grade.ts.
 *
 * Layout of a content folder:
 *   manifest.yaml          content_version and solution_salt
 *   puzzles/**\/<id>.yaml   one puzzle per file
 *   cards/<level>.yaml     review cards of one level
 *   codex.yaml             the Codex: one definition for each term the puzzles name
 *   errors.yaml            known mistakes: a name and an error card for each error_type
 *   migrations.yaml        renamed puzzle and card ids, by content version
 *   achievements.yaml      achievements and their rules
 *   review.yaml            hard concepts, the daily puzzle and drill families
 *   <any path>.json        netlists that puzzles name, by path relative to the content folder
 *   <any path>.asm / .hex  programs that program puzzles name (World 6)
 *
 * Every check runs the real engine (src/engine): reference solutions must pass, wrong answers
 * must fail, and every misconception rule must match one of its wrong answers.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import { parse as parseYaml } from 'yaml';
import { scramble, solutionKey } from '../../src/core/scramble.ts';
import { publicQuestion } from '../../src/core/mastery.ts';
export {
  BUNDLE_FORMAT,
  BUNDLE_VERSION,
  type Bundle,
  type LockedSolution,
  type PublicPuzzle,
  type PublicSolution,
  type SolutionFile,
} from '../../src/engine/index.ts';
import {
  displayAnswer,
  normalizeAnswer,
  publicMistake,
  publicWorksheet,
  type MisconceptionRule,
  type Worksheet,
  gradeProgram,
  isProgramUnit,
  readProgram,
  type ProgramSpec,
  behaviorFromExpression,
  buildVectors,
  CIRCUIT_TYPES,
  isSequential,
  specBehavior,
  compile,
  expectedBehavior,
  grade,
  GradeSpecError,
  misconceptionBehavior,
  runVectors,
  sameBehavior,
  BUNDLE_FORMAT,
  BUNDLE_VERSION,
  type Behavior,
  type Hint,
  type Bundle,
  type LockedSolution,
  type PublicPuzzle,
  type PublicSolution,
  type SolutionFile,
  errorCard,
  type Card,
  type CardFile,
  type CodexEntry,
  type DrillFamily,
  type ReviewSettings,
  evalExpr,
  parseExpression,
  variablesOf,
  type ErrorEntry,
  type MigrationEntry,
  type Achievement,
  type Renames,
  type GradeContext,
  type GradeReport,
  type GradeSpec,
  type Netlist,
  type Puzzle,
  type Solution,
} from '../../src/engine/index.ts';

export interface Manifest {
  content_version: number;
  /** Mixed into each solution key. Not a secret: it ships in the build. */
  solution_salt: string;
  /** Points not tied to one puzzle: the start cushion and the rebuild reward. */
  economy: { start_points: number; rebuild: number; hint_price_by_world?: Record<string, number> };
}

export interface Problem {
  file: string;
  message: string;
}

export interface PuzzleEntry {
  /** Path relative to the content folder, with forward slashes. */
  file: string;
  puzzle: Puzzle;
}

export interface CardEntry {
  file: string;
  level: string;
  card: Card;
}

/** Parts every puzzle may name without a puzzle that unlocks them. */
export const BUILT_IN_PARTS = ['NAND', 'CONST', 'SPLIT', 'MERGE'];

export interface LoadedContent {
  root: string;
  manifest: Manifest;
  puzzles: PuzzleEntry[];
  cards: CardEntry[];
  /** null when codex.yaml is missing (test fixtures); then no term check runs. */
  codex: CodexEntry[] | null;
  /** null when errors.yaml is missing (test fixtures); then no error type check runs. */
  errors: ErrorEntry[] | null;
  /** Empty when migrations.yaml is missing. */
  migrations: MigrationEntry[];
  /** Empty when achievements.yaml is missing. */
  achievements: Achievement[];
  /** No hard concepts, no daily requires and no families when review.yaml is missing. */
  review: ReviewSettings;
  netlists: Record<string, Netlist>;
  /** Program texts that puzzles name, by path. */
  programs: Record<string, string>;
  /** Checked SVG diagrams that worksheets name, by path. */
  diagrams: Record<string, string>;
  /** Lesson pages (content/lessons/LXX.md) that lesson puzzles name, by path. */
  lessons: Record<string, LessonPage>;
  problems: Problem[];
}

const schemaDir = fileURLToPath(new URL('../../schemas/', import.meta.url));

interface Validators {
  netlist: ValidateFunction;
  puzzle: ValidateFunction;
  cards: ValidateFunction;
  codex: ValidateFunction;
  errors: ValidateFunction;
  migrations: ValidateFunction;
  achievements: ValidateFunction;
  review: ValidateFunction;
}

let validators: Validators | null = null;

/** ajv validators for the schemas. strictRequired is off: it flags "required" inside if/then, which is valid. */
export function schemaValidators(): Validators {
  if (!validators) {
    const ajv = new Ajv2020({ strict: true, strictRequired: false, allErrors: true });
    const load = (name: string) =>
      JSON.parse(readFileSync(join(schemaDir, name), 'utf8')) as object;
    validators = {
      netlist: ajv.compile(load('netlist.schema.json')),
      puzzle: ajv.compile(load('puzzle.schema.json')),
      cards: ajv.compile(load('cards.schema.json')),
      codex: ajv.compile(load('codex.schema.json')),
      errors: ajv.compile(load('errors.schema.json')),
      migrations: ajv.compile(load('migrations.schema.json')),
      achievements: ajv.compile(load('achievements.schema.json')),
      review: ajv.compile(load('review.schema.json')),
    };
  }
  return validators;
}

function schemaErrors(validate: ValidateFunction): string {
  return (validate.errors ?? [])
    .map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`.trim())
    .join('; ');
}

const toPosix = (p: string) => p.split(sep).join('/');

function listFiles(dir: string, ext: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return listFiles(full, ext);
      return name.endsWith(ext) ? [full] : [];
    });
}

export function readYaml(file: string): unknown {
  return parseYaml(readFileSync(file, 'utf8'), { uniqueKeys: true, prettyErrors: true });
}

/** Walks up from a file to the folder that holds manifest.yaml. */
export function findContentRoot(file: string): string | null {
  let dir = resolve(file, '..');
  while (true) {
    if (existsSync(join(dir, 'manifest.yaml'))) return dir;
    const parent = resolve(dir, '..');
    if (parent === dir) return null;
    dir = parent;
  }
}

export function readManifest(root: string, problems: Problem[]): Manifest {
  const file = join(root, 'manifest.yaml');
  const fallback: Manifest = {
    content_version: 0,
    solution_salt: '',
    economy: { start_points: 0, rebuild: 0 },
  };
  if (!existsSync(file)) {
    problems.push({ file: 'manifest.yaml', message: 'manifest.yaml is missing.' });
    return fallback;
  }
  const m = readYaml(file) as Partial<Manifest> | null;
  if (
    !m ||
    !Number.isInteger(m.content_version) ||
    (m.content_version ?? -1) < 0 ||
    typeof m.solution_salt !== 'string'
  ) {
    problems.push({
      file: 'manifest.yaml',
      message: 'Needs content_version (integer ≥ 0) and solution_salt (string).',
    });
    return fallback;
  }
  const eco = m.economy as Partial<Manifest['economy']> | undefined;
  const nat = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
  const scale = eco?.hint_price_by_world;
  if (
    scale !== undefined &&
    (typeof scale !== 'object' ||
      scale === null ||
      Object.entries(scale).some(([w, f]) => !/^[0-9]+$/.test(w) || !nat(f) || f < 1))
  ) {
    problems.push({
      file: 'manifest.yaml',
      message: 'economy.hint_price_by_world maps a world number to a whole factor ≥ 1.',
    });
    return fallback;
  }
  if (!eco || !nat(eco.start_points) || !nat(eco.rebuild)) {
    problems.push({
      file: 'manifest.yaml',
      message: 'Needs economy.start_points and economy.rebuild (integers ≥ 0).',
    });
    return fallback;
  }
  return {
    content_version: m.content_version!,
    solution_salt: m.solution_salt,
    economy: {
      start_points: eco.start_points!,
      rebuild: eco.rebuild!,
      ...(eco.hint_price_by_world ? { hint_price_by_world: eco.hint_price_by_world } : {}),
    },
  };
}

/** Every netlist path a puzzle names, with what it is for. */
export function referencedNetlists(p: Puzzle): string[] {
  const paths: (string | undefined)[] = [p.start_circuit];
  const fromSpec = (
    s: Partial<GradeSpec> & Partial<ProgramSpec> & { solution?: Solution | undefined },
  ) => {
    paths.push(s.tests?.reference, s.solution?.circuit, s.program_tests?.cpu);
    for (const m of s.misconceptions ?? []) paths.push(m.match.circuit_equals);
    for (const w of s.solution?.wrong_answers ?? []) paths.push(w.circuit);
  };
  fromSpec(p);
  for (const s of p.sections ?? []) fromSpec(s);
  return [...new Set(paths.filter((x): x is string => x !== undefined))].sort();
}

/** Every diagram path a puzzle names (worksheets of the puzzle and of its sections). */
export function referencedDiagrams(p: Puzzle): string[] {
  const paths = [
    p.worksheet?.diagram?.file,
    ...(p.sections ?? []).map((s) => s.worksheet?.diagram?.file),
  ];
  return [...new Set(paths.filter((x): x is string => x !== undefined))].sort();
}

/**
 * Problems with an SVG diagram. A diagram must be a plain, safe, themeable SVG: a viewBox, no
 * script, no event handler, no link, no style block and no fixed colour (parts take their colour
 * from classes that the theme styles, or from currentColor).
 */
export function diagramProblems(svg: string): string[] {
  const out: string[] = [];
  if (!/^<svg[\s>]/.test(svg)) out.push('must start with <svg>.');
  if (!/viewBox="[^"]+"/.test(svg)) out.push('needs a viewBox, so it can scale.');
  if (/<(script|foreignObject|style|image)\b/i.test(svg))
    out.push('must not hold script, style, image or foreignObject elements.');
  if (/\son[a-z]+\s*=/i.test(svg)) out.push('must not hold event handlers.');
  if (/href\s*=/i.test(svg)) out.push('must not hold links.');
  for (const [, v] of svg.matchAll(/\b(?:fill|stroke|color|style)\s*=\s*"([^"]*)"/gi))
    if (!/^(none|currentColor)$/.test(v!))
      out.push('must not set a colour or style: use a class (wire, part, label, note, on).');
  return out;
}

/** Box-drawing characters: a figure that holds them is a diagram drawn as text. */
export const TEXT_ART = /[─-╿]/;

/** Every program path a puzzle names. */
export function referencedPrograms(p: Puzzle): string[] {
  const paths: (string | undefined)[] = [];
  const fromUnit = (u: Partial<ProgramSpec> & { solution?: Solution; start_program?: string }) => {
    paths.push(u.start_program, u.solution?.program);
    for (const m of u.misconceptions ?? []) paths.push(m.match.program_equals);
    for (const w of u.solution?.wrong_answers ?? []) paths.push(w.program);
  };
  fromUnit(p);
  for (const s of p.sections ?? []) fromUnit(s);
  return [...new Set(paths.filter((x): x is string => x !== undefined))].sort();
}

/** Loads one netlist file and checks it against the netlist schema. */
export function loadNetlist(
  root: string,
  path: string,
  problems: Problem[],
  from: string,
): Netlist | null {
  const file = join(root, path);
  if (!existsSync(file)) {
    problems.push({ file: from, message: `Netlist "${path}" does not exist.` });
    return null;
  }
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    problems.push({ file: path, message: `Not valid JSON: ${(e as Error).message}` });
    return null;
  }
  const { netlist } = schemaValidators();
  if (!netlist(data)) {
    problems.push({
      file: path,
      message: `Does not match the netlist schema: ${schemaErrors(netlist)}`,
    });
    return null;
  }
  return data as Netlist;
}

/** Loads one puzzle file and checks it against the puzzle schema. */
export function loadPuzzle(root: string, file: string, problems: Problem[]): Puzzle | null {
  const rel = toPosix(relative(root, file));
  let data: unknown;
  try {
    data = readYaml(file);
  } catch (e) {
    problems.push({ file: rel, message: `Not valid YAML: ${(e as Error).message}` });
    return null;
  }
  const { puzzle } = schemaValidators();
  if (!puzzle(data)) {
    problems.push({
      file: rel,
      message: `Does not match the puzzle schema: ${schemaErrors(puzzle)}`,
    });
    return null;
  }
  return data as Puzzle;
}

/** A lesson page: its Markdown body and its sources. */
export interface LessonPage {
  body: string;
  sources: string[];
}

/** Diagram paths named in a lesson body, as ![alt](diagrams/name.svg) lines. */
/** A lesson section marked to be read at a puzzle: "## Title" then "<!-- with: puzzle-id -->". */
export interface LaterSection {
  puzzle: string;
  title: string;
  /** The section with its heading, without the marker line. */
  body: string;
}

const WITH_MARKER = /^<!-- with: ([a-zA-Z0-9-]+) -->$/;

/**
 * Splits a lesson body (learning review #1): sections whose first line is "<!-- with: id -->" move
 * to that puzzle's "Before you start" page; the rest stays the level's overview.
 */
export function splitLesson(body: string): { main: string; later: LaterSection[] } {
  const parts = body.split(/^(?=## )/m);
  const main: string[] = [];
  const later: LaterSection[] = [];
  for (const part of parts) {
    const lines = part.split('\n');
    const m = lines[0]?.startsWith('## ') ? WITH_MARKER.exec(lines[1] ?? '') : null;
    if (!m) {
      main.push(part);
      continue;
    }
    later.push({
      puzzle: m[1]!,
      title: lines[0]!.slice(3).trim(),
      body: [lines[0], ...lines.slice(2)].join('\n').trimEnd() + '\n',
    });
  }
  return { main: main.join('').trimEnd() + '\n', later };
}

export const lessonDiagrams = (body: string): string[] =>
  [...body.matchAll(/^!\[[^\]]+\]\((diagrams\/[a-z0-9-]+\.svg)\)\s*$/gm)].map((m) => m[1]!);

/** Reads a lesson page: YAML front matter (sources) between --- lines, then the body. */
function loadLesson(root: string, path: string, problems: Problem[]): LessonPage | null {
  const f = join(root, path);
  if (!existsSync(f)) {
    problems.push({ file: path, message: 'The lesson file does not exist.' });
    return null;
  }
  const text = readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!m) {
    problems.push({ file: path, message: 'A lesson starts with front matter between --- lines.' });
    return null;
  }
  const meta = (parseYaml(m[1]!) ?? {}) as { sources?: unknown };
  if (!Array.isArray(meta.sources) || meta.sources.length === 0) {
    problems.push({ file: path, message: 'Front matter needs sources.' });
    return null;
  }
  return { body: m[2]!.trim(), sources: meta.sources.map(String) };
}

/** Loads the manifest, every puzzle and every netlist the puzzles name. */
export function loadContent(root: string): LoadedContent {
  const problems: Problem[] = [];
  const manifest = readManifest(root, problems);
  const puzzles: PuzzleEntry[] = [];
  const netlists: Record<string, Netlist> = {};
  const programs: Record<string, string> = {};
  const diagrams: Record<string, string> = {};
  const lessons: Record<string, LessonPage> = {};
  const loadDiagram = (path: string, from: string) => {
    if (path in diagrams) return;
    const f = join(root, path);
    if (!existsSync(f)) {
      problems.push({ file: from, message: `Diagram "${path}" does not exist.` });
      return;
    }
    const svg = readFileSync(f, 'utf8').replace(/\r\n/g, '\n').trim();
    for (const m of diagramProblems(svg))
      problems.push({ file: path, message: `The diagram ${m}` });
    diagrams[path] = svg;
  };
  for (const file of listFiles(join(root, 'puzzles'), '.yaml')) {
    const p = loadPuzzle(root, file, problems);
    if (!p) continue;
    const rel = toPosix(relative(root, file));
    puzzles.push({ file: rel, puzzle: p });
    for (const path of referencedNetlists(p)) {
      if (path in netlists) continue;
      const n = loadNetlist(root, path, problems, rel);
      if (n) netlists[path] = n;
    }
    for (const path of referencedDiagrams(p)) loadDiagram(path, rel);
    if (p.lesson && !(p.lesson in lessons)) {
      const l = loadLesson(root, p.lesson, problems);
      if (l) {
        lessons[p.lesson] = l;
        for (const d of lessonDiagrams(l.body)) loadDiagram(d, p.lesson);
      }
    }
    for (const path of referencedPrograms(p)) {
      if (path in programs) continue;
      const f = join(root, path);
      if (!existsSync(f))
        problems.push({ file: rel, message: `Program "${path}" does not exist.` });
      else programs[path] = readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
    }
  }
  const cards: CardEntry[] = [];
  for (const file of listFiles(join(root, 'cards'), '.yaml')) {
    const rel = toPosix(relative(root, file));
    let data: unknown;
    try {
      data = readYaml(file);
    } catch (e) {
      problems.push({ file: rel, message: `Not valid YAML: ${(e as Error).message}` });
      continue;
    }
    const validate = schemaValidators().cards;
    if (!validate(data)) {
      problems.push({
        file: rel,
        message: `Does not match the cards schema: ${schemaErrors(validate)}`,
      });
      continue;
    }
    const cf = data as CardFile;
    for (const card of cf.cards) cards.push({ file: rel, level: cf.level, card });
  }
  const codex = loadList<{ terms: CodexEntry[] }>(root, 'codex.yaml', 'codex', problems)?.terms;
  const errors = loadList<{ errors: ErrorEntry[] }>(
    root,
    'errors.yaml',
    'errors',
    problems,
  )?.errors;
  const migrations = loadList<{ migrations: MigrationEntry[] }>(
    root,
    'migrations.yaml',
    'migrations',
    problems,
  )?.migrations;
  const achievements = loadList<{ achievements: Achievement[] }>(
    root,
    'achievements.yaml',
    'achievements',
    problems,
  )?.achievements;
  const review = loadList<ReviewSettings>(root, 'review.yaml', 'review', problems);
  return {
    root,
    manifest,
    puzzles,
    cards,
    codex: codex ?? null,
    errors: errors ?? null,
    migrations: migrations ?? [],
    achievements: achievements ?? [],
    review: review ?? {
      hard_concepts: [],
      daily: { requires: [], brief: '', tip: '' },
      families: [],
    },
    netlists,
    programs,
    diagrams,
    lessons,
    problems,
  };
}

/** Verbs that start an instruction in a brief (STE-80: instructions are verb first). */
const INSTRUCTION_VERB =
  /^(Add|Answer|Build|Choose|Compare|Compile|Compute|Connect|Copy|Count|Divide|Do|Encode|Estimate|Fill|Find|Fix|Follow|Give|Go|Keep|Load|Make|Mark|Multiply|Name|Pass|Practise|Put|Quantize|Read|Reverse|Run|Set|Show|Sort|Split|Step|Stop|Store|Sum|Trace|Translate|Try|Turn|Use|Wire|Write)\b/;

/** Whether a brief tells the player what to do: a question, or a sentence that starts with a verb. */
export function briefHasTask(brief: string): boolean {
  const text = brief.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  if (text.includes('?')) return true;
  return text.split(/(?<=[.!:;])\s+/).some((s) => INSTRUCTION_VERB.test(s.replace(/^["'(]/, '')));
}

/**
 * Wording a beginner can act on: every brief holds a task (a question or an instruction), and
 * every worksheet label is a question. Runs on the real content (the test fixtures have no Codex).
 */
function checkWording(content: LoadedContent, problems: Problem[]): void {
  if (!content.codex) return;
  for (const { file, puzzle: p } of content.puzzles) {
    const units = [
      { label: p.id, brief: p.brief, worksheet: p.worksheet, hints: p.hints, tests: p.tests },
      ...(p.sections ?? []).map((s) => ({
        label: `${p.id}#${s.id}`,
        brief: s.brief,
        worksheet: s.worksheet,
        hints: s.hints,
        tests: s.tests,
      })),
    ];
    for (const u of units) {
      // A hint must not hand over the answer: no hint may state the expression the tests
      // expect (learning review 2026-12-09, finding 5).
      const flat = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();
      const spec = u.tests?.formula ?? u.tests?.expected;
      const exprs = (typeof spec === 'string' ? spec.split(';') : [])
        .map((x) => flat(x.slice(x.indexOf('=') + 1)))
        .filter((x) => x.length >= 12);
      for (const h of u.hints ?? [])
        for (const x of exprs)
          if (flat(h.text).includes(x))
            problems.push({
              file,
              message: `${u.label}: a hint states the expected expression "${x}". Give a step, not the answer.`,
            });
      if (!briefHasTask(u.brief))
        problems.push({
          file,
          message: `${u.label}: the brief does not say what to do. Add a question or a sentence that starts with a verb.`,
        });
      for (const f of u.worksheet?.fields ?? [])
        if (!f.label.includes('?'))
          problems.push({
            file,
            message: `${u.label}: the label of field "${f.id}" is not a question: "${f.label}".`,
          });
    }
  }
}

/**
 * Lessons: every [[term]] is a Codex term and every {{puzzle}} exists; a lesson teaches each term
 * of its \`terms\` in its body (as [[term]] or **term**); and, in play order, every term a puzzle
 * names was taught by a lesson at or before it. A term never comes before its lesson.
 */
function checkLessons(content: LoadedContent, problems: Problem[]): void {
  const puzzles = new Set(content.puzzles.map((e) => e.puzzle.id));
  const terms = new Set((content.codex ?? []).map((t) => t.term.toLowerCase()));
  const byId = new Map(content.puzzles.map((e) => [e.puzzle.id, e]));
  const key = (t: string) => t.toLowerCase();
  for (const { file, puzzle: p } of content.puzzles) {
    if (p.type !== 'lesson') continue;
    const l = p.lesson ? content.lessons[p.lesson] : undefined;
    if (!l) continue;
    const add = (message: string) => problems.push({ file: p.lesson!, message });
    for (const [, t] of l.body.matchAll(/\[\[([^\]]+)\]\]/g))
      if (content.codex && !terms.has(key(t!))) add(`[[${t}]] is not a Codex term.`);
    for (const [, id] of l.body.matchAll(/\{\{([^}]+)\}\}/g))
      if (!puzzles.has(id!)) add(`{{${id}}} is not a puzzle id.`);
    const shown = new Set(
      [...l.body.matchAll(/\[\[([^\]]+)\]\]|\*\*([^*]+)\*\*/g)].map((m) => key(m[1] ?? m[2]!)),
    );
    for (const t of p.terms)
      if (!shown.has(key(t)))
        problems.push({
          file,
          message: `${p.id}: the lesson does not teach "${t}": write it as [[${t}]] or **${t}** where you explain it.`,
        });
  }
  // Sections read later: the puzzle exists, is of the same level and comes after the lesson.
  // A term shown only in such a section is taught at that puzzle, not at the lesson.
  const order = puzzleOrder(content.puzzles.map((e) => e.puzzle));
  const at = new Map(order.map((id, i) => [id, i]));
  const termsAt = new Map<string, Set<string>>(); // puzzle id -> terms it teaches
  const deferred = new Map<string, Set<string>>(); // lesson id -> terms taught later
  const shownIn = (body: string) =>
    new Set([...body.matchAll(/\[\[([^\]]+)\]\]|\*\*([^*]+)\*\*/g)].map((m) => key(m[1] ?? m[2]!)));
  for (const { puzzle: p } of content.puzzles) {
    if (p.type !== 'lesson' || !p.lesson || !content.lessons[p.lesson]) continue;
    const { main, later } = splitLesson(content.lessons[p.lesson]!.body);
    const inMain = shownIn(main);
    for (const s of later) {
      const target = byId.get(s.puzzle)?.puzzle;
      if (!target || target.level !== p.level || at.get(s.puzzle)! < at.get(p.id)!) {
        problems.push({
          file: p.lesson,
          message: `Section "${s.title}" goes with ${s.puzzle}, which is not a later puzzle of ${p.level}.`,
        });
        continue;
      }
      for (const t of p.terms)
        if (!inMain.has(key(t)) && shownIn(s.body).has(key(t))) {
          (deferred.get(p.id) ?? deferred.set(p.id, new Set()).get(p.id)!).add(key(t));
          (termsAt.get(s.puzzle) ?? termsAt.set(s.puzzle, new Set()).get(s.puzzle)!).add(key(t));
        }
    }
  }
  if (!content.codex) return;
  const taught = new Set<string>();
  for (const id of order) {
    const { file, puzzle: p } = byId.get(id)!;
    for (const t of termsAt.get(id) ?? []) taught.add(t);
    if (p.type === 'lesson') {
      for (const t of p.terms) if (!deferred.get(p.id)?.has(key(t))) taught.add(key(t));
      continue;
    }
    for (const t of p.terms)
      if (!taught.has(key(t)))
        problems.push({
          file,
          message: `${p.id} uses "${t}", but no lesson before it teaches it. Teach it in the lesson of ${p.level}.`,
        });
  }
}

/** Loads codex.yaml, errors.yaml, migrations.yaml or achievements.yaml. A missing file gives null; a bad file gives a problem and null. */
function loadList<T>(
  root: string,
  name: string,
  schema: 'codex' | 'errors' | 'migrations' | 'achievements' | 'review',
  problems: Problem[],
): T | null {
  const file = join(root, name);
  if (!existsSync(file)) return null;
  let data: unknown;
  try {
    data = readYaml(file);
  } catch (e) {
    problems.push({ file: name, message: `Not valid YAML: ${(e as Error).message}` });
    return null;
  }
  const validate = schemaValidators()[schema];
  if (!validate(data)) {
    problems.push({
      file: name,
      message: `Does not match the ${schema} schema: ${schemaErrors(validate)}`,
    });
    return null;
  }
  return data as T;
}

/** Words in a sentence, for the STE-80 length limit. */
const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
/** STE-80: a description has at most 25 words. */
export const MAX_DESCRIPTION_WORDS = 25;

/** Every term in codex.yaml is named by a puzzle, and the other way round; levels match. */
function checkCodex(content: LoadedContent, problems: Problem[]): void {
  if (!content.codex) return;
  const add = (message: string) => problems.push({ file: 'codex.yaml', message });
  const key = (t: string) => t.toLowerCase();
  const firstLevel = new Map<string, { level: string; puzzle: string }>();
  const byId = new Map(content.puzzles.map((e) => [e.puzzle.id, e]));
  for (const id of puzzleOrder(content.puzzles.map((e) => e.puzzle))) {
    const p = byId.get(id)!.puzzle;
    for (const t of p.terms)
      if (!firstLevel.has(key(t))) firstLevel.set(key(t), { level: p.level, puzzle: p.id });
  }
  const seen = new Set<string>();
  for (const e of content.codex) {
    if (seen.has(key(e.term))) add(`Term "${e.term}" is in the Codex twice.`);
    seen.add(key(e.term));
    const first = firstLevel.get(key(e.term));
    if (!first) add(`Term "${e.term}" is not named by any puzzle.`);
    else if (first.level !== e.level)
      add(
        `Term "${e.term}" has level ${e.level}; it first shows in ${first.puzzle} (${first.level}).`,
      );
    if (wordCount(e.definition) > MAX_DESCRIPTION_WORDS)
      add(`Term "${e.term}": the definition has more than ${MAX_DESCRIPTION_WORDS} words.`);
  }
  for (const [t, first] of firstLevel)
    if (!seen.has(t))
      problems.push({
        file: content.puzzles.find((x) => x.puzzle.id === first.puzzle)!.file,
        message: `Term "${t}" has no entry in codex.yaml.`,
      });
}

/** Every misconception error_type has an entry in errors.yaml, and every entry is used. */
function checkErrors(content: LoadedContent, problems: Problem[]): void {
  if (!content.errors) return;
  const used = new Map<string, string>();
  for (const { file, puzzle: p } of content.puzzles) {
    const rules = [
      ...(p.misconceptions ?? []),
      ...(p.sections ?? []).flatMap((s) => s.misconceptions ?? []),
    ];
    for (const m of rules) if (!used.has(m.error_type)) used.set(m.error_type, file);
  }
  const seen = new Set<string>();
  for (const e of content.errors) {
    if (seen.has(e.id))
      problems.push({ file: 'errors.yaml', message: `Error "${e.id}" is listed twice.` });
    seen.add(e.id);
    if (!used.has(e.id))
      problems.push({
        file: 'errors.yaml',
        message: `Error "${e.id}" is not an error_type of any puzzle.`,
      });
  }
  for (const [id, file] of used)
    if (!seen.has(id))
      problems.push({ file, message: `error_type "${id}" has no entry in errors.yaml.` });
}

/** Puzzle ids in play order: each puzzle after the puzzles it requires; ties by id. Cycles are left out. */
/**
 * Renames of migrations.yaml with chains resolved (a → b, later b → c gives a → c). The entries
 * apply in content_version order.
 */
export function resolveRenames(migrations: readonly MigrationEntry[]): Renames {
  const out: Renames = { puzzles: {}, cards: {} };
  const sorted = [...migrations].sort((a, b) => a.content_version - b.content_version);
  for (const m of sorted)
    for (const kind of ['puzzles', 'cards'] as const)
      for (const [from, to] of Object.entries(m[kind] ?? {})) {
        const map = out[kind];
        for (const k of Object.keys(map)) if (map[k] === from) map[k] = to;
        map[from] = to;
      }
  for (const kind of ['puzzles', 'cards'] as const)
    out[kind] = Object.fromEntries(Object.entries(out[kind]).sort(([a], [b]) => (a < b ? -1 : 1)));
  return out;
}

/**
 * Each migration's content version is above 1, not above the manifest's, and higher than the one
 * before. An old id is no longer in use; every rename ends at an id that exists.
 */
function checkMigrations(content: LoadedContent, problems: Problem[]): void {
  const add = (message: string) => problems.push({ file: 'migrations.yaml', message });
  let last = 1;
  for (const m of content.migrations) {
    if (m.content_version <= last)
      add(`Migration ${m.content_version}: content versions must rise, starting above 1.`);
    if (m.content_version > content.manifest.content_version)
      add(
        `Migration ${m.content_version} is above the content version (${content.manifest.content_version}).`,
      );
    last = Math.max(last, m.content_version);
  }
  const current = {
    puzzles: new Set(content.puzzles.map((p) => p.puzzle.id)),
    cards: new Set([
      ...content.cards.map((c) => c.card.id),
      ...(content.errors ?? []).map((e) => errorCard(e).id),
    ]),
  };
  const renames = resolveRenames(content.migrations);
  for (const kind of ['puzzles', 'cards'] as const) {
    const what = kind === 'puzzles' ? 'Puzzle' : 'Card';
    for (const [from, to] of Object.entries(renames[kind])) {
      if (current[kind].has(from)) add(`${what} id "${from}" is renamed, but it is still in use.`);
      else if (!current[kind].has(to))
        add(`${what} id "${from}" is renamed to "${to}", which does not exist.`);
    }
  }
}

/**
 * Achievements: unique ids, short text (STE-80), rules that name real puzzles, sections, levels
 * and mistakes. A gate or depth limit must be reachable: the reference solution meets it.
 */
function checkAchievements(content: LoadedContent, problems: Problem[]): void {
  const add = (id: string, message: string) =>
    problems.push({ file: 'achievements.yaml', message: `Achievement "${id}": ${message}` });
  const seen = new Set<string>();
  const levels = new Set(content.puzzles.map((p) => p.puzzle.level));
  for (const a of content.achievements) {
    if (seen.has(a.id)) add(a.id, 'the id is used twice.');
    seen.add(a.id);
    if (wordCount(a.text) > MAX_DESCRIPTION_WORDS)
      add(a.id, `the text has more than ${MAX_DESCRIPTION_WORDS} words.`);
    const r = a.rule;
    if (r.kind === 'pass' || r.kind === 'boss_clean') {
      const p = content.puzzles.find((x) => x.puzzle.id === r.puzzle)?.puzzle;
      if (!p) {
        add(a.id, `puzzle "${r.puzzle}" does not exist.`);
        continue;
      }
      if (r.kind === 'boss_clean') {
        if (!p.sections) add(a.id, `puzzle "${r.puzzle}" is not a boss.`);
        continue;
      }
      const unit = r.section === undefined ? p : p.sections?.find((s) => s.id === r.section);
      if (!unit) {
        add(a.id, `section "${r.section}" is not in "${r.puzzle}".`);
        continue;
      }
      if (r.min_stars !== undefined && !unit.stars)
        add(a.id, 'it asks for stars, but the unit has no star targets.');
      if (r.max_gates === undefined && r.max_depth === undefined) continue;
      const ref = unit.solution?.circuit ? content.netlists[unit.solution.circuit] : undefined;
      const c = ref ? compile(ref, { sequential: true }) : null;
      if (!c?.ok) {
        add(a.id, 'it has a gate or depth limit, but no reference solution to prove it.');
        continue;
      }
      if (r.max_gates !== undefined && c.circuit.gateCount > r.max_gates)
        add(
          a.id,
          `the reference solution has ${c.circuit.gateCount} gates (limit ${r.max_gates}).`,
        );
      if (r.max_depth !== undefined && c.circuit.depth > r.max_depth)
        add(a.id, `the reference solution has depth ${c.circuit.depth} (limit ${r.max_depth}).`);
    } else if (r.kind === 'world_clean') {
      if (!content.puzzles.some((p) => p.puzzle.world === r.world && p.puzzle.sections))
        add(a.id, `world ${r.world} has no boss.`);
    } else if (r.kind === 'level_clean' || r.kind === 'level_stars') {
      if (!levels.has(r.level)) add(a.id, `level "${r.level}" has no puzzles.`);
    } else if (r.kind === 'mistake') {
      if (content.errors && !content.errors.some((e) => e.id === r.error_type))
        add(a.id, `error_type "${r.error_type}" is not in errors.yaml.`);
    }
  }
}

/** The truth table of an expression over these inputs, first input = high bit, as a string of 0 and 1. */
export function familyTable(inputs: readonly string[], expr: string): string {
  const e = parseExpression(expr);
  let out = '';
  for (let row = 0; row < 2 ** inputs.length; row++) {
    const env = Object.fromEntries(
      inputs.map((name, i) => [name, (row >> (inputs.length - 1 - i)) & 1]),
    );
    out += String(evalExpr(e, env));
  }
  return out;
}

/** A drill card's family with only the members it names. Undefined if the family is missing. */
export function cardFamily(card: Card, families: readonly DrillFamily[]): DrillFamily | undefined {
  const f = card.drill ? families.find((x) => x.id === card.drill!.family) : undefined;
  if (!f || !card.drill) return undefined;
  const names = card.drill.members;
  return {
    id: f.id,
    inputs: [...f.inputs],
    members: names ? f.members.filter((m) => names.includes(m.name)) : [...f.members],
  };
}

/**
 * review.yaml and drill cards: every expression parses and uses only its family's inputs; members
 * of a family have different names and truth tables, and no constant table; drill cards name a
 * real family and real members; daily requires and hard concepts are real; rules are short.
 */
function checkReview(content: LoadedContent, problems: Problem[]): void {
  const add = (message: string) => problems.push({ file: 'review.yaml', message });
  const { review } = content;
  const ids = new Set<string>();
  for (const f of review.families) {
    if (ids.has(f.id)) add(`Family "${f.id}" is used twice.`);
    ids.add(f.id);
    const names = new Set<string>();
    const tables = new Map<string, string>();
    for (const m of f.members) {
      const where = `Family "${f.id}", member "${m.name}"`;
      if (names.has(m.name)) add(`${where}: the name is used twice.`);
      names.add(m.name);
      if (wordCount(m.rule) > MAX_DESCRIPTION_WORDS)
        add(`${where}: the rule has more than ${MAX_DESCRIPTION_WORDS} words.`);
      let table: string;
      try {
        const vars = [...variablesOf(parseExpression(m.expr))];
        const extra = vars.filter((v) => !f.inputs.includes(v));
        if (extra.length > 0) add(`${where}: ${extra.join(', ')} is not an input of the family.`);
        table = familyTable(f.inputs, m.expr);
      } catch (e) {
        add(`${where}: ${(e as Error).message}`);
        continue;
      }
      if (/^0+$|^1+$/.test(table)) add(`${where}: the output never changes.`);
      const same = tables.get(table);
      if (same) add(`${where}: it has the same truth table as "${same}".`);
      tables.set(table, m.name);
    }
  }
  const puzzleIds = new Set(content.puzzles.map((p) => p.puzzle.id));
  for (const r of review.daily.requires)
    if (!puzzleIds.has(r)) add(`daily.requires: puzzle "${r}" does not exist.`);
  const concepts = new Set(content.puzzles.flatMap((p) => p.puzzle.concepts));
  for (const c of review.hard_concepts)
    if (!concepts.has(c)) add(`hard_concepts: no puzzle names concept "${c}".`);
  for (const { file, card } of content.cards) {
    if (!card.drill?.family) continue;
    const f = review.families.find((x) => x.id === card.drill!.family);
    if (!f) {
      problems.push({
        file,
        message: `Card "${card.id}": family "${card.drill.family}" is not in review.yaml.`,
      });
      continue;
    }
    for (const n of card.drill.members ?? [])
      if (!f.members.some((m) => m.name === n))
        problems.push({ file, message: `Card "${card.id}": "${n}" is not a member of "${f.id}".` });
  }
}

export function puzzleOrder(puzzles: Pick<Puzzle, 'id' | 'requires' | 'order'>[]): string[] {
  const byId = new Map(puzzles.map((p) => [p.id, p]));
  const done = new Set<string>();
  const order: string[] = [];
  // Ready puzzles go by level (the id prefix), then by order, then by id.
  const rank = (id: string) => byId.get(id)!.order ?? 0;
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const ids = [...byId.keys()].sort(
    (a, b) => cmp(a.slice(0, 3), b.slice(0, 3)) || rank(a) - rank(b) || cmp(a, b),
  );
  let progress = true;
  while (progress) {
    progress = false;
    for (const id of ids) {
      if (done.has(id)) continue;
      const reqs = (byId.get(id)!.requires ?? []).filter((r) => byId.has(r));
      if (reqs.every((r) => done.has(r))) {
        done.add(id);
        order.push(id);
        progress = true;
        break;
      }
    }
  }
  return order;
}

/** Checks cards, puzzle order (requires) and that every chip a puzzle allows was unlocked before it. */
function checkLinks(content: LoadedContent, problems: Problem[]): void {
  const cardIds = new Map<string, string>();
  for (const { file, level, card } of content.cards) {
    const add = (message: string) => problems.push({ file, message });
    if (file.split('/').pop() !== `${level}.yaml`) add(`File name must be "${level}.yaml".`);
    if (!card.id.startsWith(`${level}-`))
      add(`Card id "${card.id}" must start with its level "${level}-".`);
    const other = cardIds.get(card.id);
    if (other) add(`Card id "${card.id}" is also used by ${other}.`);
    cardIds.set(card.id, file);
  }

  const puzzles = new Map(content.puzzles.map((e) => [e.puzzle.id, e]));
  const unlockedBy = new Map<string, string>();
  for (const { file, puzzle: p } of content.puzzles) {
    // The map prints this tag on the puzzle's chip in full (see chipTag in src/ui/game/phases.ts).
    const tag = p.chip_tag ?? p.unlocks_part ?? (p.id.split('-').pop() ?? p.id).toUpperCase();
    if (!p.sections && tag.length > 8)
      problems.push({
        file,
        message: `Chip tag "${tag}" is longer than 8 letters. Give the puzzle a shorter chip_tag.`,
      });
    if (p.unlocks_part === undefined) continue;
    if (BUILT_IN_PARTS.includes(p.unlocks_part))
      problems.push({ file, message: `unlocks_part "${p.unlocks_part}" is a built-in part.` });
    const other = unlockedBy.get(p.unlocks_part);
    if (other)
      problems.push({
        file,
        message: `Part "${p.unlocks_part}" is also unlocked by ${other}.`,
      });
    else unlockedBy.set(p.unlocks_part, p.id);
  }

  const ordered = new Set(puzzleOrder(content.puzzles.map((e) => e.puzzle)));
  for (const { file, puzzle: p } of content.puzzles) {
    const add = (message: string) => problems.push({ file, message });
    for (const c of p.cards ?? [])
      if (!cardIds.has(c)) add(`Card "${c}" is not in any file in cards/.`);
    for (const r of p.requires ?? []) {
      if (r === p.id) add('A puzzle cannot require itself.');
      else if (!puzzles.has(r)) add(`Required puzzle "${r}" does not exist.`);
    }
    if (!ordered.has(p.id)) add('This puzzle is in a loop of "requires".');

    // Every chip the puzzle allows must be unlocked by a puzzle it (indirectly) requires.
    const before = new Set<string>();
    const stack = [...(p.requires ?? [])];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (before.has(id) || id === p.id) continue;
      before.add(id);
      stack.push(...(puzzles.get(id)?.puzzle.requires ?? []));
    }
    const allowed = [
      ...(p.allowed_parts ?? []),
      ...(p.sections ?? []).flatMap((s) => s.allowed_parts ?? []),
    ];
    for (const part of new Set(allowed)) {
      if (BUILT_IN_PARTS.includes(part)) continue;
      const by = unlockedBy.get(part);
      if (by === undefined) add(`Allowed part "${part}" is unlocked by no puzzle.`);
      else if (!before.has(by))
        add(`Allowed part "${part}" comes from "${by}", which this puzzle does not require.`);
    }
  }
}

function describeFailure(r: GradeReport): string {
  if (r.status === 'invalid') {
    const errs = r.netlistErrors.map((e) => e.message);
    return [...r.issues.map((i) => `${i.message} [${i.refs.join(', ')}]`), ...errs].join(' ');
  }
  const f = r.tests?.firstFailure;
  if (f === null || f === undefined || !r.tests) return 'unknown failure';
  const row = r.tests.results[f]!;
  return `${r.tests.failed} of ${r.tests.total} vectors fail; first: inputs ${JSON.stringify(row.inputs)}, expected ${JSON.stringify(row.expected)}, got ${JSON.stringify(row.actual)}`;
}

/** Checks one gradeable unit: a circuit puzzle or one boss section. */
function checkSpec(
  label: string,
  file: string,
  spec: GradeSpec,
  solution: Solution,
  ctx: GradeContext,
  problems: Problem[],
  options: { requireThreeStars: boolean },
): void {
  const add = (message: string) => problems.push({ file, message: `${label}: ${message}` });
  try {
    const { vectors } = buildVectors(spec, ctx);
    const rows = vectors.map((v) => v.inputs);
    const ref = solution.circuit === undefined ? undefined : ctx.netlists[solution.circuit];
    // Tests may list their rows (with partial expected values) and no expected, formula or
    // reference: then the reference solution (checked to pass below) stands for the correct
    // behavior.
    const t = spec.tests;
    const listedOnly =
      t.expected === undefined && t.formula === undefined && t.reference === undefined;
    const refCompiled = ref && listedOnly ? compile(ref, { sequential: isSequential(spec) }) : null;
    const expected: Behavior = refCompiled?.ok
      ? specBehavior(spec, refCompiled.circuit)
      : expectedBehavior(spec, ctx);

    // 1. The reference solution passes.
    if (ref) {
      const r = grade(spec, ref, ctx);
      if (r.status !== 'pass')
        add(`reference solution "${solution.circuit}" does not pass: ${describeFailure(r)}`);
      else if (options.requireThreeStars && r.stars < 3) {
        add(
          `reference solution gets ${r.stars} star(s) (gates ${r.gateCount}, depth ${r.depth}); the 3-star targets cannot be reached.`,
        );
      }
    }

    // 2. Every wrong answer fails (and is a valid circuit, so it fails for the right reason).
    const wrongBehaviors: { label: string; behavior: Behavior }[] = [];
    solution.wrong_answers.forEach((w, i) => {
      const wl = w.circuit ?? w.expression ?? `#${i}`;
      if (w.circuit !== undefined) {
        const n = ctx.netlists[w.circuit];
        if (!n) return;
        const r = grade(spec, n, ctx);
        if (r.status === 'pass') add(`wrong answer "${wl}" passes the tests; it must fail.`);
        else if (r.status === 'invalid')
          add(`wrong answer "${wl}" cannot be tested: ${describeFailure(r)}`);
        const c = compile(n, { sequential: isSequential(spec) });
        if (c.ok) wrongBehaviors.push({ label: wl, behavior: specBehavior(spec, c.circuit) });
      } else if (w.expression !== undefined) {
        const b = behaviorFromExpression(w.expression, spec.pins);
        if (runVectors(b, vectors).passed)
          add(`wrong answer "${wl}" passes the tests; it must fail.`);
        wrongBehaviors.push({ label: wl, behavior: b });
      }
    });

    // 3. Every misconception rule matches at least one wrong answer, and never a correct circuit.
    for (const rule of spec.misconceptions ?? []) {
      const b = misconceptionBehavior(rule, spec, ctx);
      if (sameBehavior(b, expected, rows))
        add(`misconception "${rule.error_type}" matches the correct answer.`);
      if (!wrongBehaviors.some((w) => sameBehavior(b, w.behavior, rows))) {
        add(
          `misconception "${rule.error_type}" matches none of the wrong answers. Add its example to wrong_answers.`,
        );
      }
    }
  } catch (e) {
    if (e instanceof GradeSpecError) add(e.message);
    else throw e;
  }
}

/** Checks one program unit: the reference program passes, wrong programs fail, mistakes match. */
function checkProgramSpec(
  label: string,
  file: string,
  spec: ProgramSpec,
  solution: Solution,
  startProgram: string | undefined,
  content: LoadedContent,
  problems: Problem[],
): void {
  const add = (message: string) => problems.push({ file, message: `${label}: ${message}` });
  const ctx = { netlists: content.netlists, programs: content.programs };
  const fmt = spec.program_tests.format;
  const after = spec.program_tests.asm_after;
  if (after !== undefined) {
    if (fmt !== 'hex') add('asm_after is for hex puzzles only.');
    if (!content.puzzles.some((p) => p.puzzle.id === after))
      add(`asm_after names "${after}", which is not a puzzle.`);
  }
  try {
    if (solution.program === undefined) {
      add('A program puzzle needs solution.program.');
      return;
    }
    const text = content.programs[solution.program];
    if (text === undefined) return;
    const r = gradeProgram(spec, text, ctx);
    if (r.status === 'invalid')
      add(
        `reference program "${solution.program}" has errors: ${r.errors.map((e) => `line ${e.line}: ${e.message}`).join('; ')}`,
      );
    else if (r.status !== 'pass') {
      const c = r.cases[r.firstFailure!]!;
      add(`reference program "${solution.program}" fails case "${c.name}": ${c.wrong}`);
    }
    const wrongs: string[] = [];
    for (const w of solution.wrong_answers) {
      if (w.program === undefined) {
        add('Wrong answers of a program puzzle must be programs.');
        continue;
      }
      const t = content.programs[w.program];
      if (t === undefined) continue;
      if (!readProgram(t, fmt).ok)
        add(`wrong program "${w.program}" has errors; it must run and fail.`);
      else if (gradeProgram(spec, t, ctx).status === 'pass')
        add(`wrong program "${w.program}" passes; it must fail.`);
      wrongs.push(w.program);
    }
    for (const m of spec.misconceptions ?? []) {
      const path = m.match.program_equals;
      if (path === undefined)
        add(`misconception "${m.error_type}": a program puzzle matches with program_equals.`);
      else if (!wrongs.includes(path))
        add(`misconception "${m.error_type}": "${path}" must also be one of the wrong answers.`);
      else {
        const hit = gradeProgram(spec, content.programs[path]!, ctx).misconceptions;
        if (!hit.some((x) => x.error_type === m.error_type))
          add(`misconception "${m.error_type}" does not match its own program.`);
      }
    }
    if (startProgram !== undefined) {
      const t = content.programs[startProgram];
      if (t !== undefined && gradeProgram(spec, t, ctx).status === 'pass')
        add(
          `start program "${startProgram}" already passes; the player must start from a program that fails.`,
        );
    }
  } catch (e) {
    if (e instanceof GradeSpecError) add(e.message);
    else throw e;
  }
}

/** Checks one worksheet: answers are valid, wrong answers are wrong, mistakes are wrong answers. */
function checkWorksheet(
  label: string,
  file: string,
  w: Worksheet,
  solution: Solution | undefined,
  misconceptions: MisconceptionRule[] | undefined,
  problems: Problem[],
  concepts: readonly string[] = [],
  allConcepts: ReadonlySet<string> = new Set(),
): void {
  const add = (message: string) => problems.push({ file, message: `${label}: ${message}` });
  for (const f of w.fields) {
    // A warm-up asks about an earlier level, so its concept is one that some puzzle names.
    if (f.warmup && f.concept !== undefined && !allConcepts.has(f.concept))
      add(`field "${f.id}": no puzzle names concept "${f.concept}".`);
    if (!f.warmup && f.concept !== undefined && !concepts.includes(f.concept))
      add(`field "${f.id}": concept "${f.concept}" is not one of the puzzle's concepts.`);
  }
  if (w.figure && TEXT_ART.test(w.figure))
    add(
      'the figure draws with box characters. Draw it as an SVG in content/diagrams/ (no text art).',
    );
  const ids = new Set<string>();
  const accepted = new Map<string, Set<string>>();
  for (const f of w.fields) {
    if (ids.has(f.id)) add(`field "${f.id}" is used two times.`);
    ids.add(f.id);
    const set = new Set<string>();
    for (const a of [f.answer, ...(f.accept ?? [])]) {
      const n = normalizeAnswer(f, a);
      if (n === null) add(`field "${f.id}": answer "${a}" is not a valid ${f.kind}.`);
      else set.add(n);
    }
    accepted.set(f.id, set);
    if (wordCount(f.label) > 25) add(`field "${f.id}": the label has more than 25 words.`);
  }
  const isWrong = (field: string, value: string | number) => {
    const f = w.fields.find((x) => x.id === field);
    if (!f) return null;
    const n = normalizeAnswer(f, value);
    return n !== null && !accepted.get(field)!.has(n);
  };
  if (!solution) add('A worksheet needs a solution (steps and why).');
  for (const wa of solution?.wrong_answers ?? []) {
    if (!wa.answers) {
      add('Wrong answers of a worksheet must be answers.');
      continue;
    }
    const verdicts = Object.entries(wa.answers).map(([k, v]) => isWrong(k, v));
    if (verdicts.includes(null))
      add(`wrong answer names a field that does not exist: ${Object.keys(wa.answers).join(', ')}`);
    else if (!verdicts.some((x) => x))
      add(`wrong answer ${JSON.stringify(wa.answers)} is accepted; it must fail.`);
  }
  for (const m of misconceptions ?? []) {
    const fe = m.match.field_equals;
    if (!fe) {
      add(`misconception "${m.error_type}": a worksheet matches with field_equals.`);
      continue;
    }
    if (isWrong(fe.field, fe.value ?? '') !== true)
      add(
        `misconception "${m.error_type}": "${fe.value}" must be a wrong answer for field "${fe.field}".`,
      );
    else if (
      !(solution?.wrong_answers ?? []).some((wa) => {
        const v = wa.answers?.[fe.field];
        const f = w.fields.find((x) => x.id === fe.field)!;
        return v !== undefined && normalizeAnswer(f, v) === normalizeAnswer(f, fe.value ?? '');
      })
    )
      add(`misconception "${m.error_type}": add its value to wrong_answers.`);
  }
}

/** Runs every content check. Returns the problems found (empty = content is good). */
export function checkContent(content: LoadedContent): Problem[] {
  const allConcepts = new Set(content.puzzles.flatMap((e) => e.puzzle.concepts));
  const problems = [...content.problems];
  const ctx: GradeContext = { netlists: content.netlists };
  const ids = new Map<string, string>();
  checkLinks(content, problems);
  checkCodex(content, problems);
  checkErrors(content, problems);
  checkMigrations(content, problems);
  checkAchievements(content, problems);
  checkReview(content, problems);
  checkLessons(content, problems);
  checkWording(content, problems);
  for (const { file, puzzle: p } of content.puzzles) {
    const add = (message: string) => problems.push({ file, message });
    const base = file.split('/').pop()!;
    if (base !== `${p.id}.yaml`) add(`File name must be "${p.id}.yaml".`);
    const other = ids.get(p.id);
    if (other) add(`Id "${p.id}" is also used by ${other}.`);
    ids.set(p.id, file);
    if (!p.id.startsWith(`${p.level}-`))
      add(`Id "${p.id}" must start with its level "${p.level}-".`);
    if (p.content_version > content.manifest.content_version) {
      add(
        `content_version ${p.content_version} is newer than the manifest (${content.manifest.content_version}).`,
      );
    }

    if (p.worksheet) {
      checkWorksheet(
        p.id,
        file,
        p.worksheet,
        p.solution,
        p.misconceptions,
        problems,
        p.concepts,
        allConcepts,
      );
    } else if (isProgramUnit(p)) {
      checkProgramSpec(
        p.id,
        file,
        p as Puzzle & ProgramSpec,
        p.solution!,
        p.start_program,
        content,
        problems,
      );
    } else if (CIRCUIT_TYPES.includes(p.type)) {
      const spec = p as Puzzle & GradeSpec;
      checkSpec(p.id, file, spec, p.solution!, ctx, problems, {
        requireThreeStars: p.type === 'optimize',
      });
      const start = p.start_circuit !== undefined ? ctx.netlists[p.start_circuit] : undefined;
      if (start) {
        let passes = false;
        try {
          passes = grade(spec, start, ctx).status === 'pass';
        } catch (e) {
          if (!(e instanceof GradeSpecError)) throw e;
        }
        if (p.type === 'worked' && !passes)
          add(`start circuit "${p.start_circuit}" must pass: it is the worked example.`);
        if (p.type !== 'worked' && passes)
          add(
            `start circuit "${p.start_circuit}" already passes; the player must start from an unsolved circuit.`,
          );
      }
      if (p.type === 'worked' && !start) add('A worked puzzle needs a start_circuit.');
      (p.walkthrough ?? []).forEach((step, i) => {
        for (const id of step.parts ?? [])
          if (!start?.parts.some((x) => x.id === id))
            add(`Walkthrough step ${i + 1}: part "${id}" is not in the start circuit.`);
        for (const [name, v] of Object.entries(step.inputs ?? {})) {
          const pin = spec.pins.inputs.find((x) => x.name === name);
          if (!pin) add(`Walkthrough step ${i + 1}: "${name}" is not an input pin.`);
          else if (v >= 2 ** pin.width)
            add(`Walkthrough step ${i + 1}: ${name} = ${v} does not fit in ${pin.width} bits.`);
        }
        if (wordCount(step.text) > 40)
          add(`Walkthrough step ${i + 1} has more than 40 words. Split it.`);
      });
    }
    if (p.type === 'boss') {
      const sectionIds = new Set<string>();
      for (const s of p.sections ?? []) {
        if (sectionIds.has(s.id)) add(`Section id "${s.id}" is used twice.`);
        if (s.start_from !== undefined && !sectionIds.has(s.start_from))
          add(`Section "${s.id}": start_from "${s.start_from}" must be an earlier section.`);
        for (const l of s.lamps ?? [])
          if (!s.pins?.outputs.some((o) => o.name === l.pin && o.width === 1))
            add(`Section "${s.id}": lamp "${l.pin}" must be a 1-bit output.`);
        if (s.replay) {
          const outs = new Set((s.pins?.outputs ?? []).map((o) => o.name));
          if (s.tests?.mode !== 'clocked') add(`Section "${s.id}": a replay needs clocked tests.`);
          for (const pin of [...s.replay.pins, ...(s.replay.labels ?? []).map((l) => l.pin)])
            if (!outs.has(pin)) add(`Section "${s.id}": replay pin "${pin}" is not an output.`);
        }
        sectionIds.add(s.id);
        if (s.worksheet)
          checkWorksheet(
            `${p.id}#${s.id}`,
            file,
            s.worksheet,
            s.solution,
            s.misconceptions,
            problems,
            p.concepts,
            allConcepts,
          );
        else if (isProgramUnit(s))
          checkProgramSpec(
            `${p.id}#${s.id}`,
            file,
            s as typeof s & ProgramSpec,
            s.solution,
            s.start_program,
            content,
            problems,
          );
        else
          checkSpec(`${p.id}#${s.id}`, file, s as GradeSpec, s.solution, ctx, problems, {
            requireThreeStars: false,
          });
      }
      const qIds = new Set((p.mastery_check ?? []).map((q) => q.id));
      if (qIds.size !== (p.mastery_check ?? []).length) add('Mastery question ids must be unique.');
      (p.mastery_check ?? []).forEach((q) => {
        if (q.answer >= q.choices.length)
          add(`Mastery question "${q.id}": answer ${q.answer} is not one of the choices.`);
        for (const w of q.was ?? [])
          if (w >= q.choices.length)
            add(`Mastery question "${q.id}": was ${w} is not one of the choices.`);
        (q.variants ?? []).forEach((v, i) => {
          if (v.answer >= v.choices.length)
            add(
              `Mastery question "${q.id}" variant ${i + 1}: the answer is not one of the choices.`,
            );
        });
      });
    }
  }
  return problems;
}

export interface BuildOutput {
  bundle: Bundle;
  /** File name (relative to the output folder) → file. */
  solutions: Record<string, SolutionFile>;
}

function lockSolution(
  s: Solution,
  netlists: Record<string, Netlist>,
  programs: Record<string, string>,
): LockedSolution {
  const locked: LockedSolution = {
    ...(s.circuit !== undefined ? { circuit: netlists[s.circuit]! } : {}),
    ...(s.program !== undefined ? { program: programs[s.program]! } : {}),
    steps: s.steps,
    why: s.why,
    wrong_answers: s.wrong_answers.map((w) => ({
      ...(w.circuit !== undefined ? { circuit: netlists[w.circuit]! } : {}),
      ...(w.program !== undefined ? { program: programs[w.program]! } : {}),
      ...(w.answers !== undefined ? { answers: w.answers } : {}),
      ...(w.expression !== undefined ? { expression: w.expression } : {}),
      why_wrong: w.why_wrong,
    })),
  };
  if (s.gate_count_note !== undefined) locked.gate_count_note = s.gate_count_note;
  return locked;
}

const publicSolution = (s: Solution): PublicSolution => ({
  cost: s.cost,
  unlock_after: s.unlock_after,
});

/** Builds the bundle and the scrambled solution files. Run only on content with no problems. */
export function buildContent(content: LoadedContent): BuildOutput {
  const { manifest, netlists } = content;
  const solutions: Record<string, SolutionFile> = {};
  const runtimeNetlists = new Set<string>();
  const lock = (lockId: string, s: Solution, w?: Worksheet) => {
    const locked = lockSolution(s, netlists, content.programs);
    if (w) locked.answers = Object.fromEntries(w.fields.map((f) => [f.id, displayAnswer(f)]));
    const data = scramble(JSON.stringify(locked), solutionKey(lockId, manifest.solution_salt));
    solutions[`solutions/${lockId}.json`] = {
      id: lockId,
      content_version: manifest.content_version,
      data,
    };
  };
  const runtimePrograms = new Set<string>();
  const runtime = (s: Partial<GradeSpec> & Partial<ProgramSpec> & { start_program?: string }) => {
    if (s.tests?.reference) runtimeNetlists.add(s.tests.reference);
    if (s.program_tests) runtimeNetlists.add(s.program_tests.cpu);
    if (s.start_program) runtimePrograms.add(s.start_program);
    for (const m of s.misconceptions ?? []) {
      if (m.match.circuit_equals) runtimeNetlists.add(m.match.circuit_equals);
      if (m.match.program_equals) runtimePrograms.add(m.match.program_equals);
    }
  };

  /** A worksheet unit as shipped: answers and mistake values become hashes. */
  const sheetOut = (
    unit: string,
    w: Worksheet | undefined,
    ms: MisconceptionRule[] | undefined,
  ): { worksheet?: ReturnType<typeof publicWorksheet>; misconceptions?: MisconceptionRule[] } => {
    if (!w) return {};
    const salt = manifest.solution_salt;
    const out: {
      worksheet: ReturnType<typeof publicWorksheet>;
      misconceptions?: MisconceptionRule[];
    } = {
      worksheet: publicWorksheet(salt, unit, w, (f) => content.diagrams[f] ?? ''),
    };
    if (ms)
      out.misconceptions = ms.map((m) =>
        m.match.field_equals
          ? {
              ...m,
              match: {
                field_equals: publicMistake(salt, unit, w, {
                  field: m.match.field_equals.field,
                  value: m.match.field_equals.value ?? '',
                }),
              },
            }
          : m,
      );
    return out;
  };

  /** Gates and depth of a unit's reference circuit (combinational ones only: depth needs no loop). */
  const metrics = (s?: Solution): { reference_metrics?: { gates: number; depth: number } } => {
    const n = s?.circuit ? netlists[s.circuit] : undefined;
    const c = n ? compile(n, { sequential: true }) : null;
    return c?.ok && c.circuit.loopGates === 0
      ? { reference_metrics: { gates: c.circuit.gateCount, depth: c.circuit.depth } }
      : {};
  };

  /** Hint prices grow with the world; the old price stays as `was_cost` for hints opened before. */
  const priced = (p: Puzzle): Puzzle => {
    const f = manifest.economy.hint_price_by_world?.[String(p.world)] ?? 1;
    if (f === 1) return p;
    const scale = (hs: Hint[]) =>
      hs.map((h) => (h.cost > 0 ? { ...h, cost: h.cost * f, was_cost: h.cost } : h));
    return {
      ...p,
      hints: scale(p.hints),
      ...(p.sections ? { sections: p.sections.map((s) => ({ ...s, hints: scale(s.hints) })) } : {}),
    };
  };
  // Lesson sections that move to the puzzle that first uses them.
  const laterFor = new Map<string, { titles: string[]; body: string }>();
  for (const page of Object.values(content.lessons))
    for (const s of splitLesson(page.body).later) {
      const x = laterFor.get(s.puzzle) ?? { titles: [], body: '' };
      x.titles.push(s.title);
      x.body += (x.body ? '\n' : '') + s.body;
      laterFor.set(s.puzzle, x);
    }
  const byId = new Map(content.puzzles.map((e) => [e.puzzle.id, e.puzzle]));
  const puzzles = puzzleOrder(content.puzzles.map((e) => e.puzzle))
    .map((id) => byId.get(id)!)
    .map((p): PublicPuzzle => {
      const { solution, sections, mastery_check, worksheet, lesson, ...rest } = priced(
        structuredClone(p),
      );
      const page = lesson ? content.lessons[lesson] : undefined;
      const main = page ? splitLesson(page.body).main : '';
      const before = laterFor.get(p.id);
      const out: PublicPuzzle = {
        ...rest,
        ...(page
          ? {
              lesson: {
                body: main,
                sources: page.sources,
                diagrams: Object.fromEntries(
                  lessonDiagrams(main).map((d) => [d, content.diagrams[d] ?? '']),
                ),
              },
            }
          : {}),
        ...(before
          ? {
              before: {
                titles: before.titles,
                body: before.body,
                sources: [],
                diagrams: Object.fromEntries(
                  lessonDiagrams(before.body).map((d) => [d, content.diagrams[d] ?? '']),
                ),
              },
            }
          : {}),
        ...sheetOut(p.id, worksheet, rest.misconceptions),
        ...metrics(solution),
      };
      if (mastery_check)
        out.mastery_check = mastery_check.map((q) =>
          publicQuestion(manifest.solution_salt, p.id, q),
        );
      runtime(p);
      if (p.start_circuit) runtimeNetlists.add(p.start_circuit);
      if (solution) {
        lock(p.id, solution, p.worksheet);
        out.solution = publicSolution(solution);
      }
      if (sections) {
        out.sections = sections.map((sec) => {
          runtime(sec);
          const lockId = `${p.id}--${sec.id}`;
          lock(lockId, sec.solution, sec.worksheet);
          const { worksheet: w, ...secRest } = sec;
          return {
            ...secRest,
            ...sheetOut(lockId, w, sec.misconceptions),
            ...metrics(sec.solution),
            solution: publicSolution(sec.solution),
          };
        });
      }
      return out;
    });

  const bundleNetlists: Record<string, Netlist> = {};
  for (const path of [...runtimeNetlists].sort()) bundleNetlists[path] = netlists[path]!;
  return {
    bundle: {
      format: BUNDLE_FORMAT,
      version: BUNDLE_VERSION,
      content_version: manifest.content_version,
      solution_salt: manifest.solution_salt,
      economy: manifest.economy,
      puzzles,
      cards: [
        ...content.cards.map(({ card }) => {
          const family = cardFamily(card, content.review.families);
          return family ? { ...card, family } : card;
        }),
        ...(content.errors ?? []).map(errorCard),
      ].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      codex: [...(content.codex ?? [])].sort((a, b) =>
        a.term.toLowerCase() < b.term.toLowerCase() ? -1 : 1,
      ),
      errors: [...(content.errors ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)),
      achievements: content.achievements,
      review: {
        hard_concepts: [...content.review.hard_concepts],
        daily: { ...content.review.daily, requires: [...content.review.daily.requires] },
      },
      renames: resolveRenames(content.migrations),
      netlists: bundleNetlists,
      programs: Object.fromEntries(
        [...runtimePrograms].sort().map((path) => [path, content.programs[path]!]),
      ),
    },
    solutions,
  };
}
