// Dev helper: assembles an .asm file (content/programs/asm/) into commented hex for hand-assembly
// puzzles. Usage: node scripts/asm-to-hex.ts <in.asm> <out.hex> [title]
import { readFileSync, writeFileSync } from 'node:fs';
import { assemble, disassembleAt, hex2 } from '../src/engine/isa.ts';
const [, , src, out, title] = process.argv;
const text = readFileSync(src!, 'utf8');
const r = assemble(text);
if (!r.ok) {
  console.error(r.errors);
  process.exit(1);
}
const { image, used, labels } = r.program;
const byAddr = Object.fromEntries(Object.entries(labels).map(([k, v]) => [v, k]));
const set = new Set(used);
const lines: string[] = title ? [`; ${title}`] : [];
let last = -1;
for (let at = 0; at < 256;) {
  if (!set.has(at)) {
    at++;
    continue;
  }
  if (at !== last) lines.push(`@${hex2(at)}`);
  const d = disassembleAt(image, at);
  const size = set.has(at + 1) ? d.size : 1;
  const bytes = Array.from({ length: size }, (_, k) => hex2(image[at + k]!)).join(' ');
  const label = byAddr[at] ? `${byAddr[at]}: ` : '';
  lines.push(`${bytes.padEnd(8)}; ${hex2(at)}  ${label}${size === d.size ? d.text : '.byte'}`);
  at += size;
  last = at;
}
writeFileSync(out!, lines.join('\n') + '\n');
console.log(out, used.length, 'bytes');
