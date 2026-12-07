/**
 * Playtest package: one HTML page that holds the whole game (code, styles, worker and content),
 * plus a short read-me, in a zip to send to testers. The page opens from file:// with no server
 * and makes no network call (CLAUDE.md rule 1).
 *
 *   release/cpu-tutor-playtest-c<content version>.html
 *   release/cpu-tutor-playtest-c<content version>.zip   (the page + READ-ME.txt)
 *
 * Usage: node scripts/package-playtest.ts
 * Exit code: 0 = good, 1 = content problems or build error.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { buildContent, checkContent, loadContent } from './lib/content.ts';
import { inlinePage, zipStore } from './lib/playtest.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(root, 'dist-playtest');
const releaseDir = join(root, 'release');

const content = loadContent(join(root, 'content'));
const problems = checkContent(content);
if (problems.length > 0) {
  console.error(`Content check failed: ${problems.length} problem(s).`);
  for (const p of problems) console.error(`  ${p.file}: ${p.message}`);
  process.exit(1);
}
const version = content.manifest.content_version;
const { bundle, solutions } = buildContent(content);
const files: Record<string, string> = { 'bundle.json': JSON.stringify(bundle) };
for (const [rel, file] of Object.entries(solutions)) files[rel] = JSON.stringify(file);

process.env.CPU_TUTOR_PLAYTEST = '1';
await build({
  root,
  configFile: join(root, 'vite.playtest.config.ts'),
  logLevel: 'warn',
});

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? listFiles(join(dir, d.name)) : [join(dir, d.name)],
  );
}
const assets: Record<string, string> = {};
for (const file of listFiles(outDir)) {
  const rel = relative(outDir, file).split(sep).join('/');
  if (rel !== 'index.html') assets[`./${rel}`] = readFileSync(file, 'utf8');
}
const page = inlinePage(readFileSync(join(outDir, 'index.html'), 'utf8'), assets, files);
rmSync(outDir, { recursive: true, force: true });

const name = `cpu-tutor-playtest-c${version}`;
const readMe = [
  'CPU Tutor: playtest build',
  '',
  `Content version ${version}.`,
  '',
  `1. Unzip this folder.`,
  `2. Open ${name}.html in Chrome, Edge or Firefox.`,
  '3. Play. Your progress stays in this browser on this computer.',
  '4. When you stop, open Stats and select "Export stats". Send the file to the game author.',
  '',
  'The game makes no network calls. The stats file holds no personal data.',
  'If you open the page from a different folder, the browser can see it as a new game.',
  '',
].join('\r\n');

mkdirSync(releaseDir, { recursive: true });
const enc = new TextEncoder();
writeFileSync(join(releaseDir, `${name}.html`), page);
const zip = zipStore([
  { name: `${name}/${name}.html`, data: enc.encode(page) },
  { name: `${name}/READ-ME.txt`, data: enc.encode(readMe) },
]);
writeFileSync(join(releaseDir, `${name}.zip`), zip);
console.log(
  `Wrote ${relative(process.cwd(), resolve(releaseDir, `${name}.zip`))} (${Math.round(zip.length / 1024)} kB): ${Object.keys(files).length} content file(s) in one page.`,
);
