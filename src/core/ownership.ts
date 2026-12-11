/**
 * "Running on your CPU" (game designer review #3): how many parts of the course CPU are chips the
 * player built. A part counts as the player's when the player packed a chip of that name (not a
 * loaner) and, for a combinational chip, it gives the same outputs as the reference chip: on every
 * input when the inputs have at most EXHAUSTIVE_BITS bits, else on SAMPLES seeded inputs. Because
 * a counted chip behaves like the reference, grading on the course CPU does not change.
 * A pure function of the chips and the content (CLAUDE.md rule 3).
 */
import { compile, evaluate, type CircuitDef, type Netlist } from '../engine/index.ts';
import type { ChipEntry } from './chips.ts';
import { chipLibrary } from './chips.ts';
import { createRng } from './rng.ts';

export const EXHAUSTIVE_BITS = 12;
export const SAMPLES = 256;

export interface Ownership {
  /** Chip parts of the CPU that are the player's. */
  yours: number;
  /** All chip parts of the CPU. */
  total: number;
  /** Names of the player's chips that the CPU uses, sorted. */
  names: string[];
}

const asNetlist = (name: string, def: CircuitDef, chips: Record<string, CircuitDef>): Netlist => ({
  format: 'cpu-tutor/netlist',
  version: 1,
  name,
  ...def,
  chips,
});

/** True when the two chips give the same outputs (see above). Sequential chips: true. */
function sameBehaviour(
  name: string,
  mine: ChipEntry,
  ref: CircuitDef,
  refLib: Record<string, CircuitDef>,
  myLib: Record<string, CircuitDef>,
): boolean {
  const a = compile(asNetlist(name, mine.def, myLib));
  const b = compile(asNetlist(name, ref, refLib));
  if (!a.ok || !b.ok) return a.ok === b.ok; // both sequential (loops): the name decides
  const pins = ref.inputs;
  const bits = pins.reduce((n, p) => n + p.width, 0);
  const vectors: number[][] = [];
  if (bits <= EXHAUSTIVE_BITS)
    for (let v = 0; v < 2 ** bits; v++) {
      let rest = v;
      vectors.push(
        pins.map((p) => {
          const x = rest % 2 ** p.width;
          rest = Math.floor(rest / 2 ** p.width);
          return x;
        }),
      );
    }
  else {
    const rng = createRng(bits * 7919 + name.length);
    for (let i = 0; i < SAMPLES; i++) vectors.push(pins.map((p) => rng.int(0, 2 ** p.width - 1)));
  }
  try {
    for (const v of vectors) {
      const inputs = Object.fromEntries(pins.map((p, i) => [p.name, v[i]!]));
      const x = evaluate(a.circuit, inputs);
      const y = evaluate(b.circuit, inputs);
      if (ref.outputs.some((o) => x[o.name] !== y[o.name])) return false;
    }
  } catch {
    return false; // different pins
  }
  return true;
}

export function cpuOwnership(cpu: Netlist, chips: Record<string, ChipEntry>): Ownership {
  const refLib = cpu.chips ?? {};
  const myLib = chipLibrary(chips);
  const verdict = new Map<string, boolean>();
  const mine = (name: string) => {
    if (!verdict.has(name)) {
      const c = chips[name];
      const ref = refLib[name];
      verdict.set(
        name,
        c !== undefined &&
          !c.loaner &&
          ref !== undefined &&
          c.inputs.length === ref.inputs.length &&
          sameBehaviour(name, c, ref, refLib, myLib),
      );
    }
    return verdict.get(name)!;
  };
  let yours = 0;
  let total = 0;
  const names = new Set<string>();
  for (const p of cpu.parts) {
    if (p.type !== 'CHIP') continue;
    total++;
    if (mine(p.chip)) {
      yours++;
      names.add(p.chip);
    }
  }
  return { yours, total, names: [...names].sort() };
}
