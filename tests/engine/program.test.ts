import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  assemble,
  compileCpu,
  Computer,
  DataCache,
  disassembleAt,
  formatOfText,
  gradeProgram,
  INSTRUCTIONS,
  readHex,
  type ProgramSpec,
} from '../../src/engine/index.ts';
import { loadContent } from '../../scripts/lib/content.ts';

const content = loadContent(fileURLToPath(new URL('../../content', import.meta.url)));
const cpuNet = content.netlists['references/cpu.json']!;
const cpu = compileCpu(cpuNet);
const ctx = { netlists: content.netlists, programs: content.programs };

const image = (src: string) => {
  const r = assemble(src);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.program.image;
};

describe('assembler and disassembler', () => {
  it('assembles every instruction, and the disassembler reads it back', () => {
    const lines = INSTRUCTIONS.map((i) => {
      switch (i.shape) {
        case 'rr':
          return `${i.mnemonic} R1, R2`;
        case 'r':
          return `${i.mnemonic} R3`;
        case 'ri':
          return `${i.mnemonic} R2, 0x7F`;
        case 'addr':
          return `${i.mnemonic} 0x40`;
        case 'ld':
          return `${i.mnemonic} R1, [R2]`;
        case 'st':
          return `${i.mnemonic} [R1], R2`;
        default:
          return i.mnemonic;
      }
    });
    const r = assemble(lines.join('\n'));
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    let at = 0;
    for (const line of lines) {
      const d = disassembleAt(r.program.image, at);
      expect(d.text.replace('0x7F', '0x7F')).toBe(line.replace('0x40', '0x40'));
      at += d.size;
    }
  });

  it('finds labels in two passes, and reports bad lines with their numbers', () => {
    const r = assemble('  JMP end\nloop: NOP\nend: HALT\n.org 0x80\ndata: .byte 1, 2, 0xFF');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.program.labels).toEqual({ loop: 2, end: 3, data: 0x80 });
    expect(r.program.image.slice(0, 4)).toEqual([0xb0, 0x03, 0xf1, 0xf0]);
    expect(r.program.image.slice(0x80, 0x83)).toEqual([1, 2, 0xff]);
    const bad = assemble('ADD R0\nFOO R1\nLDI R4, 1\nJMP nowhere\nsub: NOP');
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.errors.map((e) => e.line)).toEqual([1, 2, 3, 4, 5]);
  });

  it('reads hex with comments and @ addresses', () => {
    const r = readHex('90 05 ; LDI R0, 5\n@80 2A\n');
    expect(r.ok && r.program.image[1]).toBe(5);
    expect(r.ok && r.program.image[0x80]).toBe(0x2a);
    expect(readHex('9G').ok).toBe(false);
  });
});

describe('the course CPU', () => {
  it('runs ALU ops, loads, stores, the stack and a call', () => {
    const m = new Computer(
      cpu,
      image(`
        LDI R0, 6
        LDI R1, 0x80
        ST [R1], R0
        LD R2, [R1]
        PUSH R2
        CALL twice
        POP R3
        LDI R1, 0xF2
        ST [R1], R0
        HALT
      twice:
        ADD R0, R0
        RET`),
    );
    m.run(500);
    const v = m.view();
    expect(v.halted).toBe(true);
    expect(v.regs).toEqual([12, 0xf2, 6, 6]);
    expect(v.memory[0x80]).toBe(6);
    expect(v.sp).toBe(0xf0);
    expect(v.display).toBe(12);
    expect(v.shown).toEqual([12]);
  });

  it('sets the flags with CMP and branches on them', () => {
    const run = (a: number, b: number) => {
      const m = new Computer(
        cpu,
        image(`
          LDI R0, ${a}
          LDI R1, ${b}
          LDI R2, 0
          CMP R0, R1
          JZ eq
          JC ge
          LDI R2, 1     ; less
          HALT
        eq: LDI R2, 2
          HALT
        ge: LDI R2, 3
          HALT`),
      );
      m.run(200);
      return m.view().regs[2];
    };
    expect([run(3, 9), run(7, 7), run(9, 3)]).toEqual([1, 2, 3]);
  });

  it('compares signed numbers with JL (N ≠ V), where JN fails on overflow', () => {
    const run = (a: number, b: number, jump: string) => {
      const m = new Computer(
        cpu,
        image(`
          LDI R0, ${a}
          LDI R1, ${b}
          LDI R2, 0
          CMP R0, R1
          ${jump} less
          HALT
        less: LDI R2, 1
          HALT`),
      );
      m.run(200);
      return { r2: m.view().regs[2], v: m.view().flags.V };
    };
    // 100 − (−100) = 200 overflows: N = 1, V = 1. JN wrongly says "less"; JL is right.
    expect(run(100, 0x9c, 'JN')).toEqual({ r2: 1, v: 1 });
    expect(run(100, 0x9c, 'JL').r2).toBe(0);
    expect(run(0x9c, 100, 'JL').r2).toBe(1);
    expect(run(3, 9, 'JL').r2).toBe(1);
    expect(run(9, 3, 'JL').r2).toBe(0);
    expect(run(0x80, 0x80, 'JV').r2).toBe(0);
    expect(run(0x80, 1, 'JV').r2).toBe(1);
  });

  it('steps one instruction, steps back, and reads the switches', () => {
    const m = new Computer(cpu, image('LDI R1, 0xF0\nLD R0, [R1]\nHALT'), 0x5a);
    m.stepInstruction();
    expect(m.view().regs[1]).toBe(0xf0);
    expect(m.view().pc).toBe(2);
    m.stepInstruction();
    expect(m.view().regs[0]).toBe(0x5a);
    m.back();
    m.back();
    expect(m.view().regs[0]).toBe(0);
    m.run(100);
    expect(m.view().halted).toBe(true);
  });
});

describe('switches over time', () => {
  it('reads the switch value of the current cycle, and the viewer can flip a switch', () => {
    const prog = image(`LDI R1, 0xF0
wait: LD R0, [R1]
LDI R2, 0
CMP R0, R2
JZ wait
HALT`);
    const m = new Computer(cpu, prog, 0, [{ cycle: 100, value: 0x42 }]);
    m.run(50);
    expect(m.halted).toBe(false);
    expect(m.view().switches).toBe(0);
    m.run(400);
    expect(m.halted).toBe(true);
    expect(m.view().regs[0]).toBe(0x42);
    expect(m.cycles).toBeGreaterThan(100);
    const n = new Computer(cpu, prog);
    n.run(30);
    n.setSwitches(0x09);
    n.run(200);
    expect(n.view().regs[0]).toBe(0x09);
  });
});

describe('program grading', () => {
  const sum = content.puzzles.find((e) => e.puzzle.id === 'L13-sum')!.puzzle as ProgramSpec;

  it('passes the reference program and names a known mistake', () => {
    const ok = gradeProgram(sum, content.programs['programs/L13-sum.hex']!, ctx);
    expect(ok.status).toBe('pass');
    expect(ok.stars).toBe(3);
    const wrong = gradeProgram(sum, content.programs['programs/L13-sum-end-test.hex']!, ctx);
    expect(wrong.status).toBe('fail');
    expect(wrong.cases[wrong.firstFailure!]!.name).toBe('N = 0');
    expect(wrong.misconceptions.map((m) => m.error_type)).toEqual(['loop-test-at-end']);
  });

  it('checks SP after HALT and names a RET with a value left on the stack', () => {
    const boss = content.puzzles.find((e) => e.puzzle.id === 'L14-boss')!.puzzle;
    const mul = boss.sections!.find((x) => x.id === 'mul')! as unknown as ProgramSpec;
    expect(gradeProgram(mul, content.programs['programs/L14-boss-mul.hex']!, ctx).status).toBe(
      'pass',
    );
    const r = gradeProgram(mul, content.programs['programs/L14-boss-mul-noret.hex']!, ctx);
    expect(r.status).toBe('fail');
    expect(r.misconceptions.map((m) => m.error_type)).toEqual(['ret-wrong-address']);
    const rev = content.puzzles.find((e) => e.puzzle.id === 'L14-reverse')!.puzzle as ProgramSpec;
    const extra = gradeProgram(rev, content.programs['programs/L14-reverse-extra.hex']!, ctx);
    expect(extra.cases[0]!.wrong).toBe('SP = 0xEF, expected 0xF0');
  });

  it('reports program errors as invalid, and grades the same way twice', () => {
    const bad = gradeProgram(sum, '98 8', ctx);
    expect(bad.status).toBe('invalid');
    expect(bad.errors[0]!.line).toBe(1);
    const text = content.programs['programs/L13-sum.hex']!;
    const a = gradeProgram(sum, text, ctx);
    const b = gradeProgram(sum, text, ctx);
    expect(a.cycles).toBe(b.cycles);
    expect(a.cases.map((c) => c.cycles)).toEqual(b.cases.map((c) => c.cycles));
  });
});

describe('the assembler after L13 (asm_after) and the MAC unit', () => {
  it('a hex puzzle with asm_after grades bytes as hex and anything else as assembly', () => {
    expect(formatOfText('; bytes\n@00\n9C 80 ; LDI\nF0', 'hex')).toBe('hex');
    expect(formatOfText('LDI R0, 5\nHALT', 'hex')).toBe('asm');
    expect(formatOfText('F0', 'asm')).toBe('asm');
    const p = content.puzzles.find((x) => x.puzzle.id === 'L14-copy')!.puzzle as ProgramSpec & {
      solution: { program: string };
    };
    const hex = content.programs[p.solution.program]!;
    // The same program, as assembly: the disassembler gives it back.
    const r = readHex(hex);
    if (!r.ok) throw new Error('hex');
    const lines: string[] = [];
    for (let at = 0; at < 0x40;) {
      if (!r.program.used.includes(at)) {
        at++;
        continue;
      }
      const d = disassembleAt(r.program.image, at);
      lines.push(`.org 0x${at.toString(16)}`, d.text);
      at += d.size;
    }
    const asm = lines.join('\n');
    expect(gradeProgram(p, hex, ctx).status).toBe('pass');
    const noAsm = { ...p, program_tests: { ...p.program_tests } };
    delete noAsm.program_tests.asm_after;
    expect(gradeProgram(noAsm, asm, ctx).status).toBe('invalid');
    expect(gradeProgram(p, asm, ctx).status).toBe('pass');
  });

  it('the MAC ports multiply and add: ACC = ACC + A × B, wrapping at 256', () => {
    const m = new Computer(
      cpu,
      image(`LDI R1, 0xF7
ST [R1], R0
LDI R0, 3
LDI R1, 0xF4
ST [R1], R0
LDI R0, 5
LDI R1, 0xF5
ST [R1], R0
LDI R0, 0xFF
ST [R1], R0
LDI R1, 0xF6
LD R2, [R1]
HALT`),
    );
    while (!m.halted && m.cycles < 1000) m.stepInstruction();
    // 3 × 5 + 3 × 255 = 15 + 765 = 780 = 12 (mod 256): 3 × (−1) is −3.
    expect(m.view().mac).toBe(12);
    expect(m.view().macA).toBe(3);
    expect(m.view().regs[2]).toBe(12);
    // The bench names the port of the last MAC access: step back to the read of F6.
    let sawRead = false;
    for (let i = 0; i < 6 && !sawRead; i++) {
      m.back();
      sawRead = m.view().macPort === 0xf6;
    }
    expect(sawRead).toBe(true);
  });
});

describe('the data cache model', () => {
  it('counts hits and misses of data reads, not instruction fetches', () => {
    const c = new DataCache({ lines: 2, block: 4 });
    expect([0x80, 0x81, 0x84, 0x88, 0x81].map((a) => c.access(a, false).hit)).toEqual([
      false,
      true,
      false,
      false, // 88 uses line 0 too: it replaces 80–83
      false,
    ]);
    const p = content.puzzles.find((x) => x.puzzle.id === 'L19-rows')!.puzzle as ProgramSpec;
    const start = gradeProgram(p, content.programs['programs/L19-rows-start.asm']!, ctx);
    expect(start.status).toBe('fail');
    expect(start.misses).toBe(32);
    const rows = gradeProgram(p, content.programs['programs/L19-rows.asm']!, ctx);
    expect(rows.status).toBe('pass');
    expect(rows.misses).toBe(8);
    // Each miss waits 10 cycles (cache.penalty): fewer misses really run faster.
    expect(start.cycles).toBe(540 + 32 * 10);
    expect(rows.cycles).toBe(460 + 8 * 10);
  });

  it('counts a load whose address equals the PC as a data access', () => {
    // LD R0, [R1] at 03 reads address 03, its own address: still a data read, not a fetch.
    const m = new Computer(
      cpu,
      image(`LDI R1, 3
LD R0, [R1]
HALT`),
      0,
      [],
      { lines: 2, block: 4 },
    );
    while (!m.halted && m.cycles < 100) m.stepInstruction();
    expect(m.view().cache?.misses).toBe(1);
  });
});
