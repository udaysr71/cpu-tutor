/**
 * Economy check (runs in CI): for each world, a player who opens every hint but buys no
 * solution must never be refused a hint and must end the world with points left.
 *
 *   npm run economy [-- --content <dir>]
 *
 * Exit codes: 0 good, 1 the economy fails, 2 the content has problems.
 */
import { resolve } from 'node:path';
import { buildContent, checkContent, loadContent } from './lib/content.ts';
import { simulateHintHeavyPlayer } from './lib/economy.ts';

const args = process.argv.slice(2);
const i = args.indexOf('--content');
const root = resolve(i >= 0 && args[i + 1] ? args[i + 1]! : 'content');
const content = loadContent(root);
const problems = checkContent(content);
if (problems.length > 0) {
  console.error(
    `Content has ${problems.length} problem(s). Run "npm run build:content -- --check".`,
  );
  process.exit(2);
}
const results = simulateHintHeavyPlayer(buildContent(content).bundle);
let ok = true;
console.log('World  Puzzles  Lowest  End balance  Result');
for (const r of results) {
  const good = r.balance > 0 && r.refused.length === 0;
  ok &&= good;
  console.log(
    `${String(r.world).padStart(5)}  ${String(r.puzzles).padStart(7)}  ${String(r.lowest).padStart(6)}  ${String(r.balance).padStart(11)}  ${good ? 'ok' : 'FAIL'}`,
  );
  for (const h of r.refused) console.log(`       refused: ${h} (not enough points)`);
}
const withReviews = simulateHintHeavyPlayer(buildContent(content).bundle, { reviews: true });
console.log(
  'For information: the same player who also reviews every new card (one day, cap applies):',
);
for (const r of withReviews)
  console.log(`  world ${r.world}: lowest ${r.lowest}, end ${r.balance}`);
console.log(
  ok ? 'Economy check passed.' : 'Economy check failed: a hint-heavy player runs out of points.',
);
process.exit(ok ? 0 : 1);
