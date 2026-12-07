/**
 * Packed chips. A chip is a passed circuit used as a black box. It keeps its own chip library,
 * so it works without the chips it was built from.
 */
import type { CircuitDef, Netlist, PinDef } from '../engine/index.ts';

export interface ChipEntry {
  name: string;
  /** The puzzle whose passed circuit became this chip. */
  puzzle: string;
  inputs: PinDef[];
  outputs: PinDef[];
  /** The chip's circuit. */
  def: CircuitDef;
  /** Chips the circuit uses, as they were when it was packed. */
  library: Record<string, CircuitDef>;
  /** A loaner: the reference chip, borrowed (no stars). The player's own pack replaces it. */
  loaner?: true;
}

/** Makes a chip from a netlist. */
export function packChip(name: string, puzzle: string, netlist: Netlist): ChipEntry {
  const { inputs, outputs, parts, wires } = structuredClone(netlist);
  return {
    name,
    puzzle,
    inputs,
    outputs,
    def: { inputs, outputs, parts, wires },
    library: structuredClone(netlist.chips ?? {}),
  };
}

/**
 * One flat chip library for a set of chips: each chip's own circuit, and for chips it uses that
 * are not in the set, the copy it was packed with. A chip in the set wins over a packed copy of
 * the same name; both passed the same puzzle, so they behave the same.
 */
export function chipLibrary(chips: Record<string, ChipEntry>): Record<string, CircuitDef> {
  const lib: Record<string, CircuitDef> = {};
  const names = Object.keys(chips).sort();
  for (const n of names) for (const [k, v] of Object.entries(chips[n]!.library)) lib[k] ??= v;
  for (const n of names) lib[n] = chips[n]!.def;
  return lib;
}

/** The chips that `parts` use, directly or inside other chips, taken from `lib`. */
export function usedChips(
  chipNames: Iterable<string>,
  lib: Record<string, CircuitDef>,
): Record<string, CircuitDef> {
  const out: Record<string, CircuitDef> = {};
  const stack = [...chipNames];
  while (stack.length > 0) {
    const name = stack.pop()!;
    const def = lib[name];
    if (out[name] || !def) continue;
    out[name] = def;
    for (const p of def.parts) if (p.type === 'CHIP') stack.push(p.chip);
  }
  return Object.fromEntries(
    Object.keys(out)
      .sort()
      .map((k) => [k, out[k]!]),
  );
}

/** A chip as a stand-alone netlist with its own library: the content of a .chip.json file. */
export function chipNetlist(chip: ChipEntry): Netlist {
  const n: Netlist = {
    format: 'cpu-tutor/netlist',
    version: 1,
    name: chip.name,
    ...structuredClone(chip.def),
  };
  if (Object.keys(chip.library).length > 0) n.chips = structuredClone(chip.library);
  return n;
}
