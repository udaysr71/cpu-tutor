// Prints each level's puzzles in play order and any teaching-order problem. Exits 1 on a problem.
import { fileURLToPath } from 'node:url';
import { buildContent, loadContent } from './lib/content.ts';
import { orderIssues } from './lib/order.ts';

const b = buildContent(loadContent(fileURLToPath(new URL('../content', import.meta.url)))).bundle;
for (const l of [...new Set(b.puzzles.map((p) => p.level))])
  console.log(
    `${l}: ${b.puzzles
      .filter((p) => p.level === l)
      .map((p) => `${p.id}(${p.type}${p.unlocks_part ? '→' + p.unlocks_part : ''})`)
      .join('  ')}`,
  );
const issues = orderIssues(b);
console.log(`\nIssues:\n${issues.length ? issues.join('\n') : 'none'}`);
process.exitCode = issues.length ? 1 : 0;
