/**
 * The text netlist mode (a text netlist mode, so screen-reader users
 * can build circuits as text). One line per part, then one line per wire:
 *
 *   NAND n1          NAND n2 8        (an 8-bit bus NAND)
 *   CONST k 1        CONST k 0x05 8   (value, then width)
 *   SPLIT s 8        MERGE m 8        CHIP x AND
 *   A -> n1.a        n1.out -> OUT
 *
 * Text after "#" is a comment. The pins come from the puzzle and do not change here.
 */
import type { Netlist, Part, PinDef } from '../../engine/index.ts';

export function netlistToText(n: Pick<Netlist, 'parts' | 'wires'>): string {
  const parts = n.parts.map((p) => {
    switch (p.type) {
      case 'NAND':
        return `NAND ${p.id}${p.width && p.width > 1 ? ` ${p.width}` : ''}`;
      case 'CONST':
        return `CONST ${p.id} ${p.value}${p.width && p.width > 1 ? ` ${p.width}` : ''}`;
      case 'SPLIT':
      case 'MERGE':
        return `${p.type} ${p.id} ${p.width}`;
      case 'CHIP':
        return `CHIP ${p.id} ${p.chip}`;
    }
  });
  return (
    ['# parts', ...parts, '# wires', ...n.wires.map((w) => `${w.from} -> ${w.to}`)].join('\n') +
    '\n'
  );
}

export type TextResult =
  { ok: true; netlist: Netlist } | { ok: false; errors: { line: number; message: string }[] };

const num = (t: string | undefined): number | null =>
  t === undefined
    ? null
    : /^0x[0-9a-f]+$/i.test(t)
      ? parseInt(t, 16)
      : /^\d+$/.test(t)
        ? Number(t)
        : null;

export function textToNetlist(
  text: string,
  pins: { inputs: PinDef[]; outputs: PinDef[] },
  name = 'workbench',
): TextResult {
  const parts: Part[] = [];
  const wires: { from: string; to: string }[] = [];
  const errors: { line: number; message: string }[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const t = raw.replace(/#.*/, '').trim();
    if (t === '') return;
    const wire = /^(\S+)\s*->\s*(\S+)$/.exec(t);
    if (wire) {
      wires.push({ from: wire[1]!, to: wire[2]! });
      return;
    }
    const [kind, id, a, b] = t.split(/\s+/);
    const bad = (m: string) => errors.push({ line, message: m });
    if (!id) return bad('Write a part type and a name, or a wire "from -> to".');
    switch (kind!.toUpperCase()) {
      case 'NAND': {
        const w = a === undefined ? 1 : num(a);
        if (w === null) return bad(`"${a}" is not a width.`);
        parts.push(w > 1 ? { id, type: 'NAND', width: w } : { id, type: 'NAND' });
        return;
      }
      case 'CONST': {
        const v = num(a);
        const w = b === undefined ? 1 : num(b);
        if (v === null || w === null) return bad('CONST needs a value, and maybe a width.');
        parts.push(
          w > 1 ? { id, type: 'CONST', value: v, width: w } : { id, type: 'CONST', value: v },
        );
        return;
      }
      case 'SPLIT':
      case 'MERGE': {
        const w = num(a);
        if (w === null) return bad(`${kind} needs a width.`);
        parts.push({ id, type: kind!.toUpperCase() as 'SPLIT' | 'MERGE', width: w });
        return;
      }
      case 'CHIP':
        if (!a) return bad('CHIP needs the chip name, for example CHIP x AND.');
        parts.push({ id, type: 'CHIP', chip: a });
        return;
      default:
        return bad(`"${kind}" is not a part type. Use NAND, CONST, SPLIT, MERGE or CHIP.`);
    }
  });
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    netlist: {
      format: 'cpu-tutor/netlist',
      version: 1,
      name,
      inputs: pins.inputs,
      outputs: pins.outputs,
      parts,
      wires,
    },
  };
}
