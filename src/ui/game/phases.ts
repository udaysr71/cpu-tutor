/**
 * The six phases and the level names of the course.
 * The map uses them for the level bands and the CPU die. Puzzles name only their level code.
 * TODO: move these names into content/ when the content build gets a levels file.
 */
export interface Phase {
  name: string;
  /** First and last level number of the phase, both included. */
  from: number;
  to: number;
}

export const PHASES: Phase[] = [
  { name: 'Logic', from: 0, to: 3 },
  { name: 'Arithmetic', from: 4, to: 6 },
  { name: 'Memory', from: 7, to: 10 },
  { name: 'Datapath', from: 11, to: 12 },
  { name: 'Programs', from: 13, to: 17 },
  { name: 'Modern core', from: 18, to: 21 },
  { name: 'Beyond', from: 22, to: 22 },
];

export const LEVEL_NAMES: Record<string, string> = {
  L00: 'Signals, transistors, bits',
  L01: 'The NAND world',
  L02: 'Boolean algebra',
  L03: 'Building blocks',
  L04: 'Data representation',
  L05: 'Adders',
  L06: 'Shifts and ALU',
  L07: 'One bit of memory',
  L08: 'Registers and buses',
  L09: 'State machines',
  L10: 'Memory systems',
  L11: 'Datapath',
  L12: 'ISA and control unit',
  L13: 'Branches',
  L14: 'Stack and subroutines',
  L15: 'Assembly and toolchain',
  L16: 'I/O and interrupts',
  L17: 'Capstone',
  L18: 'Pipelining',
  L19: 'Caches and RAM',
  L20: 'Modern cores and SMT',
  L21: 'Hardware for AI',
  L22: 'Advanced track',
};

/** The phase of a level code such as "L03", or undefined. */
export function phaseOf(level: string): Phase | undefined {
  const n = Number(level.replace(/^L/, ''));
  return PHASES.find((p) => n >= p.from && n <= p.to);
}

/** "L01 · The NAND world", or the code alone if the name is not known. */
export const levelLabel = (level: string) =>
  LEVEL_NAMES[level] ? `${level} · ${LEVEL_NAMES[level]}` : level;

/**
 * The tag printed on a puzzle chip: its `chip_tag`, else the part it unlocks, else the end of its
 * id. Never cut: the content check keeps every tag to 8 letters, and the chip widens
 * to fit it.
 */
export function chipTag(p: {
  id: string;
  chip_tag?: string;
  unlocks_part?: string;
  sections?: unknown;
}): string {
  if (p.sections) return 'BOSS';
  if (p.chip_tag) return p.chip_tag;
  if (p.unlocks_part) return p.unlocks_part;
  return (p.id.split('-').pop() ?? p.id).toUpperCase();
}
