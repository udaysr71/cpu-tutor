/**
 * The instruction set of the course CPU (World 6) and its tools: an assembler, a hex reader and a
 * disassembler. Pure functions: the editor, the grader and the content checks all use these.
 *
 * One instruction is one or two bytes. Byte 0 = opcode (bits 7–4), A (bits 3–2), B (bits 1–0).
 * A is the register that is written (RD); B is the source register (RS) or a sub-operation.
 *
 *   0 AND rd, rs   1 OR rd, rs    2 XOR rd, rs   3 NOT rd      (rd ← NOT rd)
 *   4 ADD rd, rs   5 SUB rd, rs   6 SHL rd       7 SHR rd
 *   8 MOV rd, rs   9 LDI rd, n    (2 bytes)      A CMP rd, rs  (flags of rd − rs)
 *   B Jcc addr     (2 bytes; cc in bits 3–0: 0 JMP, 1 JZ, 2 JNZ, 3 JC, 4 JNC, 5 JN,
 *                  6 JV, 7 JL: jump if N ≠ V, the signed less-than after CMP)
 *   C LD rd, [rs]  D ST [rd], rs
 *   E PUSH rd (B = 0), POP rd (B = 1), CALL addr (B = 2, 2 bytes), RET (B = 3)
 *   F HALT (B = 0), NOP (B = 1)
 *
 * Opcodes 0–7 are the ALU op codes. ALU operations and CMP set the flags Z, N, C and V.
 */

export const REGISTERS = ['R0', 'R1', 'R2', 'R3'] as const;

type Shape = 'rr' | 'r' | 'ri' | 'addr' | 'none' | 'ld' | 'st';

interface OpInfo {
  mnemonic: string;
  byte: number;
  shape: Shape;
}

/** Every instruction: its mnemonic, its first byte without register fields, and its operands. */
export const INSTRUCTIONS: readonly OpInfo[] = [
  { mnemonic: 'AND', byte: 0x00, shape: 'rr' },
  { mnemonic: 'OR', byte: 0x10, shape: 'rr' },
  { mnemonic: 'XOR', byte: 0x20, shape: 'rr' },
  { mnemonic: 'NOT', byte: 0x30, shape: 'r' },
  { mnemonic: 'ADD', byte: 0x40, shape: 'rr' },
  { mnemonic: 'SUB', byte: 0x50, shape: 'rr' },
  { mnemonic: 'SHL', byte: 0x60, shape: 'r' },
  { mnemonic: 'SHR', byte: 0x70, shape: 'r' },
  { mnemonic: 'MOV', byte: 0x80, shape: 'rr' },
  { mnemonic: 'LDI', byte: 0x90, shape: 'ri' },
  { mnemonic: 'CMP', byte: 0xa0, shape: 'rr' },
  { mnemonic: 'JMP', byte: 0xb0, shape: 'addr' },
  { mnemonic: 'JZ', byte: 0xb1, shape: 'addr' },
  { mnemonic: 'JNZ', byte: 0xb2, shape: 'addr' },
  { mnemonic: 'JC', byte: 0xb3, shape: 'addr' },
  { mnemonic: 'JNC', byte: 0xb4, shape: 'addr' },
  { mnemonic: 'JN', byte: 0xb5, shape: 'addr' },
  { mnemonic: 'JV', byte: 0xb6, shape: 'addr' },
  { mnemonic: 'JL', byte: 0xb7, shape: 'addr' },
  { mnemonic: 'LD', byte: 0xc0, shape: 'ld' },
  { mnemonic: 'ST', byte: 0xd0, shape: 'st' },
  { mnemonic: 'PUSH', byte: 0xe0, shape: 'r' },
  { mnemonic: 'POP', byte: 0xe1, shape: 'r' },
  { mnemonic: 'CALL', byte: 0xe2, shape: 'addr' },
  { mnemonic: 'RET', byte: 0xe3, shape: 'none' },
  { mnemonic: 'HALT', byte: 0xf0, shape: 'none' },
  { mnemonic: 'NOP', byte: 0xf1, shape: 'none' },
];

const BY_MNEMONIC = new Map(INSTRUCTIONS.map((i) => [i.mnemonic, i]));

/** Bytes of memory. The program starts at address 0. */
export const MEMORY_SIZE = 256;

export interface AsmError {
  line: number;
  message: string;
}

export interface Program {
  /** Memory image: 256 bytes, 0 where the program puts nothing. */
  image: number[];
  /** Addresses the program writes, in order. */
  used: number[];
  /** Source line of each byte address that holds the first byte of an instruction or data. */
  lines: Record<number, number>;
  labels: Record<string, number>;
}

export type AsmResult = { ok: true; program: Program } | { ok: false; errors: AsmError[] };

/** How the editor reads a program: hex bytes only (L13–L14) or assembly language (L15 on). */
export type ProgramFormat = 'hex' | 'asm';

const stripComment = (line: string) => {
  const i = line.indexOf(';');
  return (i < 0 ? line : line.slice(0, i)).trim();
};

function parseNumber(text: string): number | null {
  const t = text.trim();
  if (/^0x[0-9a-f]+$/i.test(t)) return parseInt(t.slice(2), 16);
  if (/^0b[01]+$/i.test(t)) return parseInt(t.slice(2), 2);
  if (/^-?\d+$/.test(t)) return parseInt(t, 10);
  return null;
}

/**
 * Reads a hex program: pairs of hex digits, separated by spaces. "@80" moves to address 0x80.
 * Text after ";" is a comment.
 */
export function readHex(source: string): AsmResult {
  const image = new Array<number>(MEMORY_SIZE).fill(0);
  const used: number[] = [];
  const lines: Record<number, number> = {};
  const errors: AsmError[] = [];
  let at = 0;
  source.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    for (const tok of stripComment(raw)
      .split(/[\s,]+/)
      .filter(Boolean)) {
      if (tok.startsWith('@')) {
        const a = /^@[0-9a-f]{1,2}$/i.test(tok) ? parseInt(tok.slice(1), 16) : NaN;
        if (Number.isNaN(a))
          errors.push({ line, message: `"${tok}" is not an address. Write @ and 2 hex digits.` });
        else at = a;
        continue;
      }
      if (!/^[0-9a-f]{2}$/i.test(tok)) {
        errors.push({
          line,
          message: `"${tok}" is not a byte. Write 2 hex digits, for example 9C.`,
        });
        continue;
      }
      if (at >= MEMORY_SIZE) {
        errors.push({ line, message: 'The program does not fit in 256 bytes.' });
        return;
      }
      if (lines[at] === undefined) lines[at] = line;
      image[at] = parseInt(tok, 16);
      used.push(at);
      at++;
    }
  });
  return errors.length
    ? { ok: false, errors }
    : { ok: true, program: { image, used, lines, labels: {} } };
}

function register(text: string): number | null {
  const i = REGISTERS.indexOf(text.trim().toUpperCase() as (typeof REGISTERS)[number]);
  return i < 0 ? null : i;
}

/** Splits operands at commas that are not inside brackets. */
function operands(text: string): string[] {
  return text.trim() === '' ? [] : text.split(',').map((s) => s.trim());
}

/** Size in bytes of one source line (labels removed), or an error. */
function lineSize(mnemonic: string, args: string[]): number | string {
  if (mnemonic === '.BYTE') return args.length;
  const info = BY_MNEMONIC.get(mnemonic);
  if (!info) return `"${mnemonic}" is not an instruction.`;
  return info.shape === 'ri' || info.shape === 'addr' ? 2 : 1;
}

/**
 * Assembles a program in two passes. Pass 1 finds the address of each label; pass 2 makes the
 * bytes. Directives: ".org n" (move to address n), ".byte a, b, …" (data bytes).
 */
export function assemble(source: string): AsmResult {
  const errors: AsmError[] = [];
  const labels: Record<string, number> = {};
  interface Item {
    line: number;
    at: number;
    mnemonic: string;
    args: string[];
  }
  const items: Item[] = [];
  let at = 0;
  // Pass 1: labels and addresses.
  source.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    let text = stripComment(raw);
    const m = /^([A-Za-z_][A-Za-z0-9_]*):/.exec(text);
    if (m) {
      const name = m[1]!.toLowerCase();
      if (register(name) !== null || BY_MNEMONIC.has(name.toUpperCase()))
        errors.push({ line, message: `"${m[1]}" is a register or an instruction, not a label.` });
      else if (name in labels)
        errors.push({ line, message: `Label "${m[1]}" is defined two times.` });
      else labels[name] = at;
      text = text.slice(m[0].length).trim();
    }
    if (text === '') return;
    const sp = text.search(/\s/);
    const mnemonic = (sp < 0 ? text : text.slice(0, sp)).toUpperCase();
    const args = operands(sp < 0 ? '' : text.slice(sp + 1));
    if (mnemonic === '.ORG') {
      const n = args.length === 1 ? parseNumber(args[0]!) : null;
      if (n === null || n < 0 || n >= MEMORY_SIZE)
        errors.push({ line, message: '.org needs one address from 0 to 255.' });
      else at = n;
      return;
    }
    const size = lineSize(mnemonic, args);
    if (typeof size === 'string') {
      errors.push({ line, message: size });
      return;
    }
    items.push({ line, at, mnemonic, args });
    at += size;
  });

  // Pass 2: bytes.
  const image = new Array<number>(MEMORY_SIZE).fill(0);
  const used: number[] = [];
  const lines: Record<number, number> = {};
  const value = (text: string, line: number, bits: number): number | null => {
    const n = parseNumber(text) ?? labels[text.toLowerCase()];
    if (n === undefined || n === null) {
      errors.push({ line, message: `"${text}" is not a number or a label.` });
      return null;
    }
    const min = bits === 8 ? -128 : 0;
    if (n < min || n > 255) {
      errors.push({ line, message: `${text} does not fit in one byte.` });
      return null;
    }
    return n & 0xff;
  };
  const put = (addr: number, byte: number, line: number) => {
    if (addr >= MEMORY_SIZE) {
      errors.push({ line, message: 'The program does not fit in 256 bytes.' });
      return;
    }
    if (used.includes(addr))
      errors.push({ line, message: `Address ${hex2(addr)} is used two times.` });
    image[addr] = byte;
    used.push(addr);
  };
  for (const { line, at: a, mnemonic, args } of items) {
    lines[a] = line;
    if (mnemonic === '.BYTE') {
      args.forEach((t, k) => {
        const v = value(t, line, 8);
        if (v !== null) put(a + k, v, line);
      });
      continue;
    }
    const info = BY_MNEMONIC.get(mnemonic)!;
    const need = { rr: 2, r: 1, ri: 2, addr: 1, none: 0, ld: 2, st: 2 }[info.shape];
    if (args.length !== need) {
      errors.push({ line, message: `${mnemonic} needs ${need} operand${need === 1 ? '' : 's'}.` });
      continue;
    }
    const reg = (t: string): number | null => {
      const r = register(t);
      if (r === null) errors.push({ line, message: `"${t}" is not a register. Use R0 to R3.` });
      return r;
    };
    const mem = (t: string): number | null => {
      const m = /^\[(.*)\]$/.exec(t);
      if (!m) {
        errors.push({ line, message: `Write the address register in brackets, for example [R1].` });
        return null;
      }
      return reg(m[1]!);
    };
    let b0: number | null = info.byte;
    let b1: number | null = null;
    switch (info.shape) {
      case 'rr': {
        const d = reg(args[0]!);
        const s = reg(args[1]!);
        b0 = d === null || s === null ? null : info.byte | (d << 2) | s;
        break;
      }
      case 'r': {
        const d = reg(args[0]!);
        b0 = d === null ? null : info.byte | (d << 2);
        break;
      }
      case 'ri': {
        const d = reg(args[0]!);
        b1 = value(args[1]!, line, 8);
        b0 = d === null ? null : info.byte | (d << 2);
        break;
      }
      case 'addr':
        b1 = value(args[0]!, line, 0);
        break;
      case 'ld': {
        const d = reg(args[0]!);
        const s = mem(args[1]!);
        b0 = d === null || s === null ? null : info.byte | (d << 2) | s;
        break;
      }
      case 'st': {
        const d = mem(args[0]!);
        const s = reg(args[1]!);
        b0 = d === null || s === null ? null : info.byte | (d << 2) | s;
        break;
      }
      case 'none':
        break;
    }
    if (b0 !== null) put(a, b0, line);
    if ((info.shape === 'ri' || info.shape === 'addr') && b1 !== null) put(a + 1, b1, line);
  }
  return errors.length
    ? { ok: false, errors: errors.sort((x, y) => x.line - y.line) }
    : { ok: true, program: { image, used, lines, labels } };
}

/** Reads a program in the given format. */
export function readProgram(source: string, format: ProgramFormat): AsmResult {
  return format === 'hex' ? readHex(source) : assemble(source);
}

export const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

/** The size in bytes of the instruction whose first byte is b. */
export function instructionSize(b: number): number {
  const op = b >> 4;
  return op === 0x9 || op === 0xb || b === 0xe2 ? 2 : 1;
}

/** One instruction as text, for example "ADD R0, R1" or "JNZ 0x04". Unknown bytes show as ".byte". */
export function disassembleAt(
  image: readonly number[],
  at: number,
): { text: string; size: number } {
  const b = image[at] ?? 0;
  const op = b >> 4;
  const d = REGISTERS[(b >> 2) & 3]!;
  const s = REGISTERS[b & 3]!;
  const next = `0x${hex2(image[at + 1] ?? 0)}`;
  const one = (text: string) => ({ text, size: 1 });
  if (op <= 0x7) {
    const m = INSTRUCTIONS[op]!.mnemonic;
    return one(INSTRUCTIONS[op]!.shape === 'r' ? `${m} ${d}` : `${m} ${d}, ${s}`);
  }
  switch (op) {
    case 0x8:
      return one(`MOV ${d}, ${s}`);
    case 0x9:
      return { text: `LDI ${d}, ${next}`, size: 2 };
    case 0xa:
      return one(`CMP ${d}, ${s}`);
    case 0xb: {
      const j = INSTRUCTIONS.find((i) => i.byte === b && i.shape === 'addr');
      return { text: j ? `${j.mnemonic} ${next}` : `.byte 0x${hex2(b)}`, size: 2 };
    }
    case 0xc:
      return one(`LD ${d}, [${s}]`);
    case 0xd:
      return one(`ST [${d}], ${s}`);
    case 0xe:
      return [one(`PUSH ${d}`), one(`POP ${d}`), { text: `CALL ${next}`, size: 2 }, one('RET')][
        b & 3
      ]!;
    default:
      return one((b & 3) === 0 ? 'HALT' : (b & 3) === 1 ? 'NOP' : `.byte 0x${hex2(b)}`);
  }
}
