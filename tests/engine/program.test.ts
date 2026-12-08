import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  assemble,
  compileCpu,
  Computer,
  disassembleAt,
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
