// Dev helper: runs a program on the course CPU and prints its instruction and cycle counts.
// Usage: node scripts/program-stats.ts <program.asm|.hex> [bytes at 80, comma-separated]
import { readFileSync } from 'node:fs';
import { assemble, readHex } from '../src/engine/isa.ts';
import { compileCpu } from '../src/engine/program.ts';
import { Computer } from '../src/engine/system.ts';
const cpu = compileCpu(JSON.parse(readFileSync('content/references/cpu.json', 'utf8')));
const [, , file, data] = process.argv;
const t = readFileSync(file!, 'utf8');
const r = file!.endsWith('.hex') ? readHex(t) : assemble(t);
if (!r.ok) throw new Error(JSON.stringify(r.errors));
const mem = r.program.image.slice();
(data ?? '')
  .split(',')
  .filter(Boolean)
  .forEach((x, i) => (mem[0x80 + i] = Number(x)));
const m = new Computer(cpu, mem);
let n = 0;
while (!m.halted && n < 100000) {
  m.stepInstruction();
  n++;
}
console.log(
  'instructions',
  n,
  'cycles',
  m.cycles,
  'mem80',
  m.view().memory.slice(0x80, 0x88).join(' '),
  'sp',
  m.view().sp.toString(16),
);
