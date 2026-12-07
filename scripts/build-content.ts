/**
 * Content build. Checks every puzzle with the engine, then writes:
 *   <out>/bundle.json               all puzzles (solutions locked) + run-time netlists
 *   <out>/solutions/<lock id>.json  one scrambled solution per puzzle or boss section
 *
 * Usage: node scripts/build-content.ts [--content content] [--out public/content] [--check]
 *   --check   run the checks only; write nothing.
 * Exit code: 0 = good, 1 = content problems, 2 = bad arguments.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildContent, checkContent, loadContent } from './lib/content.ts';

let args;
try {
  args = parseArgs({
    options: {
      content: { type: 'string', default: 'content' },
      out: { type: 'string', default: 'public/content' },
      check: { type: 'boolean', default: false },
    },
  }).values;
} catch (e) {
  console.error((e as Error).message);
  process.exit(2);
}

const root = resolve(args.content);
const content = loadContent(root);
const problems = checkContent(content);
if (problems.length > 0) {
  console.error(`Content check failed: ${problems.length} problem(s).`);
  for (const p of problems) console.error(`  ${p.file}: ${p.message}`);
  process.exit(1);
}
console.log(
  `Content check passed: ${content.puzzles.length} puzzle(s), ${Object.keys(content.netlists).length} netlist(s), content version ${content.manifest.content_version}.`,
);
if (args.check) process.exit(0);

const out = resolve(args.out);
const { bundle, solutions } = buildContent(content);
rmSync(out, { recursive: true, force: true });
const write = (rel: string, data: unknown) => {
  const file = join(out, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data)}\n`);
};
write('bundle.json', bundle);
for (const [rel, file] of Object.entries(solutions)) write(rel, file);
console.log(`Wrote ${out}: bundle.json and ${Object.keys(solutions).length} solution file(s).`);
