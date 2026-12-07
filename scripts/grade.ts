/**
 * Grade one netlist against one puzzle, with the same engine the app uses.
 *
 * Usage: node scripts/grade.ts <puzzle.yaml> <netlist.json> [--section <id>] [--all]
 *   --section  for a boss puzzle: the section to grade.
 *   --all      print every vector, not only the failing ones.
 * Paths inside the puzzle are read relative to the content folder (the folder with manifest.yaml).
 * Exit code: 0 = pass, 1 = fail or invalid circuit, 2 = bad arguments or bad puzzle.
 */
import { relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { grade, GradeSpecError, type GradeSpec, CIRCUIT_TYPES } from '../src/engine/index.ts';
import {
  findContentRoot,
  loadNetlist,
  loadPuzzle,
  referencedNetlists,
  type Problem,
} from './lib/content.ts';

function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: { section: { type: 'string' }, all: { type: 'boolean', default: false } },
  });
} catch (e) {
  fail((e as Error).message);
}
const [puzzleArg, netlistArg] = parsed.positionals;
if (!puzzleArg || !netlistArg || parsed.positionals.length > 2) {
  fail('Usage: node scripts/grade.ts <puzzle.yaml> <netlist.json> [--section <id>] [--all]');
}

const puzzleFile = resolve(puzzleArg);
const root = findContentRoot(puzzleFile) ?? resolve(puzzleFile, '..');
const problems: Problem[] = [];
const puzzle = loadPuzzle(root, puzzleFile, problems);
const netlists: Record<string, import('../src/engine/index.ts').Netlist> = {};
if (puzzle) {
  for (const path of referencedNetlists(puzzle)) {
    const n = loadNetlist(root, path, problems, relative(root, puzzleFile));
    if (n) netlists[path] = n;
  }
}
const netlistFile = resolve(netlistArg);
const player = loadNetlist(
  resolve(netlistFile, '..'),
  relative(resolve(netlistFile, '..'), netlistFile),
  problems,
  netlistArg,
);
if (!puzzle || !player || problems.length > 0) {
  fail(problems.map((p) => `${p.file}: ${p.message}`).join('\n'));
}

let spec: GradeSpec;
let label = puzzle.id;
if (puzzle.type === 'boss') {
  const ids = (puzzle.sections ?? []).map((s) => s.id);
  const section = puzzle.sections?.find((s) => s.id === parsed.values.section);
  if (!section) fail(`This is a boss puzzle. Pass --section with one of: ${ids.join(', ')}`);
  if (section.program_tests) fail('This section is graded with a program, not a circuit.');
  spec = section as GradeSpec;
  label = `${puzzle.id}#${section.id}`;
} else if (CIRCUIT_TYPES.includes(puzzle.type)) {
  spec = puzzle as typeof puzzle & GradeSpec;
} else {
  fail(`Puzzle type "${puzzle.type}" is not graded with a circuit.`);
}

let report;
try {
  report = grade(spec, player, { netlists });
} catch (e) {
  if (e instanceof GradeSpecError) fail(`Puzzle problem: ${e.message}`);
  throw e;
}

const fmt = (v: Record<string, number>) =>
  Object.entries(v)
    .map(([k, x]) => `${k}=${x}`)
    .join(' ');

console.log(`Puzzle:  ${label} — ${puzzle.title}`);
console.log(`Circuit: ${player.name}`);
if (report.status === 'invalid') {
  console.log('Result:  INVALID (the circuit cannot be tested)');
  for (const i of report.issues)
    console.log(`  - ${i.message}${i.refs.length ? ` [${i.refs.join(', ')}]` : ''}`);
  for (const e of report.netlistErrors) console.log(`  - ${e.circuit}: ${e.message}`);
  process.exit(1);
}
const t = report.tests!;
for (const r of t.results) {
  if (!parsed.values.all && r.passed) continue;
  const hidden = r.index >= report.hiddenFrom ? ' (hidden)' : '';
  const mark = r.passed ? 'pass' : 'FAIL';
  const detail = r.passed ? '' : `  expected ${fmt(r.expected)}  got ${fmt(r.actual)}`;
  console.log(`  [${mark}] #${r.index}${hidden}  ${fmt(r.inputs)}${detail}`);
}
console.log(`Vectors: ${t.total - t.failed} of ${t.total} pass`);
console.log(`Gates:   ${report.gateCount} NAND`);
console.log(`Depth:   ${report.depth} NAND`);
console.log(`Stars:   ${report.stars}`);
for (const m of report.misconceptions) console.log(`Hint (${m.error_type}): ${m.hint}`);
console.log(`Result:  ${report.status === 'pass' ? 'PASS' : 'FAIL'}`);
process.exit(report.status === 'pass' ? 0 : 1);
