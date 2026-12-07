/**
 * Compile a netlist into a flat, bit-level list of NAND gates in topological order.
 *
 * Steps:
 *   1. Check the structure of every circuit body (top level and each chip) once.
 *   2. Flatten: expand every chip instance and every bus into single-bit signals.
 *      Wires, SPLIT, MERGE and chip boundaries become aliases (one signal equals another).
 *   3. Resolve aliases, sort the gates in topological order (Kahn), and report loops.
 *   4. Compute metrics: gate count in NANDs and critical-path depth in NANDs.
 *
 * The result is a pure data structure; evaluate.ts runs it.
 */
import {
  IDENT_PATTERN,
  NETLIST_FORMAT,
  NETLIST_VERSION,
  isValidWidth,
  partWidth,
  type CircuitDef,
  type Netlist,
  type NetlistError,
  type NetlistErrorCode,
  type Part,
} from './netlist.ts';

/** Signal 0 is always 0 and signal 1 is always 1. */
export const SIGNAL_ZERO = 0;
export const SIGNAL_ONE = 1;

export interface CompiledPin {
  name: string;
  width: number;
  /** Signal index of each bit, low bit first. */
  bits: number[];
}

export interface CompiledCircuit {
  name: string;
  signalCount: number;
  inputs: CompiledPin[];
  outputs: CompiledPin[];
  /** Gates in topological order, packed as triples: input a, input b, output. */
  gates: Int32Array;
  /** Hierarchical part path of each gate, for example "or1/n2[0]". */
  gatePaths: string[];
  /** Number of NAND gates after flattening (every chip and bus bit counted). */
  gateCount: number;
  /** Longest path from any input or constant to any output, counted in NANDs. */
  depth: number;
  /** Signal bits of every top-level endpoint ("A", "n1.out", "n1.a"), for probes and wire values. */
  probes: Record<string, number[]>;
  /** Problems that were allowed by the compile options (unconnected pins in live mode). */
  warnings: NetlistError[];
  /** Number of gates on or after a feedback loop (sequential compile only; 0 = no loop). */
  loopGates: number;
}

export interface CompileOptions {
  /**
   * Live editing only: an unconnected input or output is a warning, and its value is 0.
   * Grading never sets this: there an unconnected pin is an error.
   */
  allowUnconnected?: boolean;
  /**
   * Sequential circuits (World 3): a gate loop (feedback, as in a latch) is allowed. The loop
   * gates come after the other gates; sequential.ts settles them. A loop of wires with no gate
   * in it is still an error.
   */
  sequential?: boolean;
}

const UNCONNECTED: readonly NetlistErrorCode[] = ['unconnected-input', 'unconnected-output'];

export type CompileResult =
  { ok: true; circuit: CompiledCircuit } | { ok: false; errors: NetlistError[] };

interface Endpoint {
  width: number;
  role: 'source' | 'sink';
}

function err(
  code: NetlistErrorCode,
  circuit: string,
  message: string,
  refs: string[] = [],
): NetlistError {
  return { code, circuit, message, refs };
}

/** The pins of a part, as endpoint name → width and role. Assumes the part is valid. */
function partPins(part: Part, chips: Record<string, CircuitDef>): Map<string, Endpoint> {
  const pins = new Map<string, Endpoint>();
  switch (part.type) {
    case 'NAND': {
      const w = partWidth(part);
      pins.set('a', { width: w, role: 'sink' });
      pins.set('b', { width: w, role: 'sink' });
      pins.set('out', { width: w, role: 'source' });
      break;
    }
    case 'CONST':
      pins.set('out', { width: partWidth(part), role: 'source' });
      break;
    case 'SPLIT':
      pins.set('in', { width: part.width, role: 'sink' });
      for (let i = 0; i < part.width; i++) pins.set(`o${i}`, { width: 1, role: 'source' });
      break;
    case 'MERGE':
      for (let i = 0; i < part.width; i++) pins.set(`i${i}`, { width: 1, role: 'sink' });
      pins.set('out', { width: part.width, role: 'source' });
      break;
    case 'CHIP': {
      const def = chips[part.chip];
      if (def) {
        for (const p of def.inputs) pins.set(p.name, { width: p.width, role: 'sink' });
        for (const p of def.outputs) pins.set(p.name, { width: p.width, role: 'source' });
      }
      break;
    }
  }
  return pins;
}

function checkPins(circuit: string, def: CircuitDef, errors: NetlistError[]): void {
  const seen = new Set<string>();
  for (const pin of [...def.inputs, ...def.outputs]) {
    if (typeof pin.name !== 'string' || !IDENT_PATTERN.test(pin.name)) {
      errors.push(
        err('bad-name', circuit, `Pin name "${String(pin.name)}" is not valid.`, [
          String(pin.name),
        ]),
      );
    } else if (seen.has(pin.name)) {
      errors.push(
        err('duplicate-name', circuit, `Pin name "${pin.name}" is used twice.`, [pin.name]),
      );
    }
    seen.add(pin.name);
    if (!isValidWidth(pin.width)) {
      errors.push(
        err('bad-width', circuit, `Pin "${pin.name}" has a width that is not 1 to 32.`, [pin.name]),
      );
    }
  }
}

/** Checks pins and parts of one circuit body (not its wires). */
function checkParts(
  circuit: string,
  def: CircuitDef,
  chips: Record<string, CircuitDef>,
  errors: NetlistError[],
): void {
  const pinNames = new Set([...def.inputs, ...def.outputs].map((p) => p.name));
  const ids = new Set<string>();
  for (const part of def.parts) {
    const id: unknown = part.id;
    if (typeof id !== 'string' || !IDENT_PATTERN.test(id)) {
      errors.push(err('bad-name', circuit, `Part id "${String(id)}" is not valid.`, [String(id)]));
      continue;
    }
    if (ids.has(id) || pinNames.has(id)) {
      errors.push(err('duplicate-name', circuit, `Name "${id}" is used twice.`, [id]));
    }
    ids.add(id);
    const type: unknown = part.type;
    switch (part.type) {
      case 'NAND':
        if (part.width !== undefined && !isValidWidth(part.width)) {
          errors.push(
            err('bad-width', circuit, `Part "${id}" has a width that is not 1 to 32.`, [id]),
          );
        }
        break;
      case 'CONST': {
        const w = partWidth(part);
        if (!isValidWidth(w)) {
          errors.push(
            err('bad-width', circuit, `Part "${id}" has a width that is not 1 to 32.`, [id]),
          );
        } else if (
          typeof part.value !== 'number' ||
          !Number.isInteger(part.value) ||
          part.value < 0 ||
          part.value >= 2 ** w
        ) {
          errors.push(
            err(
              'bad-const',
              circuit,
              `Constant "${id}" has a value that does not fit ${w} bit(s).`,
              [id],
            ),
          );
        }
        break;
      }
      case 'SPLIT':
      case 'MERGE':
        if (!isValidWidth(part.width) || part.width < 2) {
          errors.push(err('bad-width', circuit, `Part "${id}" needs a width of 2 to 32.`, [id]));
        }
        break;
      case 'CHIP':
        if (typeof part.chip !== 'string' || !Object.hasOwn(chips, part.chip)) {
          errors.push(
            err(
              'unknown-chip',
              circuit,
              `Part "${id}" uses chip "${String(part.chip)}", which is not in the library.`,
              [id],
            ),
          );
        }
        break;
      default:
        errors.push(
          err(
            'unknown-part-type',
            circuit,
            `Part "${id}" has the unknown type "${String(type)}".`,
            [id],
          ),
        );
    }
  }
}

/** Checks the wires of one circuit body. Run only when its pins and parts are valid. */
function checkWires(
  circuit: string,
  def: CircuitDef,
  chips: Record<string, CircuitDef>,
  errors: NetlistError[],
): void {
  const endpoints = new Map<string, Endpoint>();
  for (const p of def.inputs) endpoints.set(p.name, { width: p.width, role: 'source' });
  for (const p of def.outputs) endpoints.set(p.name, { width: p.width, role: 'sink' });
  for (const part of def.parts) {
    for (const [pin, ep] of partPins(part, chips)) endpoints.set(`${part.id}.${pin}`, ep);
  }

  const drivers = new Map<string, string>();
  for (const wire of def.wires) {
    const from = endpoints.get(wire.from);
    const to = endpoints.get(wire.to);
    if (!from) {
      errors.push(
        err('bad-endpoint', circuit, `Wire starts at "${wire.from}", which does not exist.`, [
          wire.from,
        ]),
      );
    }
    if (!to) {
      errors.push(
        err('bad-endpoint', circuit, `Wire ends at "${wire.to}", which does not exist.`, [wire.to]),
      );
    }
    if (!from || !to) continue;
    if (from.role !== 'source') {
      errors.push(
        err(
          'wrong-direction',
          circuit,
          `Wire starts at "${wire.from}", which is an input, not an output.`,
          [wire.from],
        ),
      );
      continue;
    }
    if (to.role !== 'sink') {
      errors.push(
        err(
          'wrong-direction',
          circuit,
          `Wire ends at "${wire.to}", which is an output, not an input.`,
          [wire.to],
        ),
      );
      continue;
    }
    if (from.width !== to.width) {
      errors.push(
        err(
          'width-mismatch',
          circuit,
          `Wire "${wire.from}" (${from.width} bit) → "${wire.to}" (${to.width} bit): widths differ.`,
          [wire.from, wire.to],
        ),
      );
      continue;
    }
    const existing = drivers.get(wire.to);
    if (existing !== undefined) {
      errors.push(
        err(
          'multiple-drivers',
          circuit,
          `"${wire.to}" has two drivers: "${existing}" and "${wire.from}".`,
          [wire.to, existing, wire.from],
        ),
      );
      continue;
    }
    drivers.set(wire.to, wire.from);
  }

  for (const [name, ep] of endpoints) {
    if (ep.role !== 'sink' || drivers.has(name)) continue;
    const isCircuitPin = !name.includes('.');
    errors.push(
      isCircuitPin
        ? err('unconnected-output', circuit, `Output pin "${name}" has no wire.`, [name])
        : err('unconnected-input', circuit, `Input "${name}" has no wire.`, [name]),
    );
  }
}

/** Finds chips that contain themselves, directly or through other chips. */
function findRecursiveChips(chips: Record<string, CircuitDef>): string[] {
  const state = new Map<string, 1 | 2>(); // 1 = on the stack, 2 = done
  const bad = new Set<string>();
  const visit = (name: string, stack: string[]): void => {
    const s = state.get(name);
    if (s === 2) return;
    if (s === 1) {
      for (const n of stack.slice(stack.indexOf(name))) bad.add(n);
      return;
    }
    state.set(name, 1);
    stack.push(name);
    for (const part of chips[name]?.parts ?? []) {
      if (part.type === 'CHIP' && Object.hasOwn(chips, part.chip)) visit(part.chip, stack);
    }
    stack.pop();
    state.set(name, 2);
  };
  for (const name of Object.keys(chips).sort()) visit(name, []);
  return [...bad].sort();
}

/** Checks the whole netlist. An empty list means it is safe to flatten. */
export function validateNetlist(netlist: Netlist): NetlistError[] {
  const errors: NetlistError[] = [];
  const top = typeof netlist.name === 'string' ? netlist.name : '(netlist)';
  if (netlist.format !== NETLIST_FORMAT || netlist.version !== NETLIST_VERSION) {
    errors.push(
      err('bad-format', top, `Expected format "${NETLIST_FORMAT}" version ${NETLIST_VERSION}.`),
    );
    return errors;
  }
  const chips = netlist.chips ?? {};
  for (const name of Object.keys(chips)) {
    if (!IDENT_PATTERN.test(name))
      errors.push(err('bad-name', name, `Chip name "${name}" is not valid.`, [name]));
  }
  const bodies: [string, CircuitDef][] = [
    [top, netlist],
    ...Object.entries(chips).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  ];
  for (const [name, def] of bodies) {
    const before = errors.length;
    checkPins(name, def, errors);
    checkParts(name, def, chips, errors);
    if (errors.length === before) checkWires(name, def, chips, errors);
  }
  for (const name of findRecursiveChips(chips)) {
    errors.push(err('recursive-chip', name, `Chip "${name}" contains itself.`, [name]));
  }
  return errors;
}

/** Mutable state while flattening. */
class Flattener {
  /** alias[s] = the signal that drives s, or -1 if s is driven by a gate, a constant or a top input. */
  readonly alias: number[] = [-1, -1];
  readonly gateA: number[] = [];
  readonly gateB: number[] = [];
  readonly gateOut: number[] = [];
  readonly gatePaths: string[] = [];
  readonly signalPaths: string[] = ['0', '1'];

  private readonly chips: Record<string, CircuitDef>;
  constructor(chips: Record<string, CircuitDef>) {
    this.chips = chips;
  }

  alloc(width: number, path: string): number[] {
    const bits: number[] = [];
    for (let i = 0; i < width; i++) {
      bits.push(this.alias.length);
      this.alias.push(-1);
      this.signalPaths.push(width === 1 ? path : `${path}[${i}]`);
    }
    return bits;
  }

  link(source: number[], sink: number[]): void {
    for (let i = 0; i < sink.length; i++) this.alias[sink[i]!] = source[i]!;
  }

  /** Expands one circuit body. `pinBits` holds the signals of its own pins. */
  expand(def: CircuitDef, pinBits: Map<string, number[]>, prefix: string): Map<string, number[]> {
    const ep = new Map<string, number[]>(pinBits);
    for (const part of def.parts) {
      const path = prefix + part.id;
      switch (part.type) {
        case 'NAND': {
          const w = partWidth(part);
          const a = this.alloc(w, `${path}.a`);
          const b = this.alloc(w, `${path}.b`);
          const out = this.alloc(w, `${path}.out`);
          ep.set(`${part.id}.a`, a).set(`${part.id}.b`, b).set(`${part.id}.out`, out);
          for (let i = 0; i < w; i++) {
            this.gateA.push(a[i]!);
            this.gateB.push(b[i]!);
            this.gateOut.push(out[i]!);
            this.gatePaths.push(w === 1 ? path : `${path}[${i}]`);
          }
          break;
        }
        case 'CONST': {
          const w = partWidth(part);
          const out = this.alloc(w, `${path}.out`);
          for (let i = 0; i < w; i++) {
            this.alias[out[i]!] =
              Math.floor(part.value / 2 ** i) % 2 === 1 ? SIGNAL_ONE : SIGNAL_ZERO;
          }
          ep.set(`${part.id}.out`, out);
          break;
        }
        case 'SPLIT': {
          const input = this.alloc(part.width, `${path}.in`);
          ep.set(`${part.id}.in`, input);
          for (let i = 0; i < part.width; i++) {
            const o = this.alloc(1, `${path}.o${i}`);
            this.alias[o[0]!] = input[i]!;
            ep.set(`${part.id}.o${i}`, o);
          }
          break;
        }
        case 'MERGE': {
          const out = this.alloc(part.width, `${path}.out`);
          ep.set(`${part.id}.out`, out);
          for (let i = 0; i < part.width; i++) {
            const inp = this.alloc(1, `${path}.i${i}`);
            this.alias[out[i]!] = inp[0]!;
            ep.set(`${part.id}.i${i}`, inp);
          }
          break;
        }
        case 'CHIP': {
          const chip = this.chips[part.chip]!;
          const inner = new Map<string, number[]>();
          for (const p of [...chip.inputs, ...chip.outputs]) {
            const bits = this.alloc(p.width, `${path}.${p.name}`);
            inner.set(p.name, bits);
            ep.set(`${part.id}.${p.name}`, bits);
          }
          this.expand(chip, inner, `${path}/`);
          break;
        }
      }
    }
    for (const wire of def.wires) this.link(ep.get(wire.from)!, ep.get(wire.to)!);
    return ep;
  }
}

/** Follows alias chains to the driving signal. Returns null for signals in a pure wire loop. */
function resolveAliases(alias: number[]): { rep: Int32Array; loopSignals: number[] } {
  const n = alias.length;
  const rep = new Int32Array(n).fill(-1);
  const loopSignals: number[] = [];
  const onPath = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    if (rep[s] !== -1) continue;
    const path: number[] = [];
    let cur = s;
    let root: number; // a signal index, or -3 for a loop
    while (true) {
      if (rep[cur] !== -1) {
        root = rep[cur]!;
        break;
      }
      if (onPath[cur]) {
        root = -3;
        break;
      }
      const next = alias[cur]!;
      if (next === -1) {
        root = cur;
        break;
      }
      onPath[cur] = 1;
      path.push(cur);
      cur = next;
    }
    if (root === -3) {
      for (const p of path) {
        rep[p] = -3;
        onPath[p] = 0;
        loopSignals.push(p);
      }
    } else {
      if (rep[cur] === -1) rep[cur] = root;
      for (const p of path) {
        rep[p] = root;
        onPath[p] = 0;
      }
    }
  }
  return { rep, loopSignals };
}

/** Validates, flattens and sorts a netlist. Never throws for a bad netlist: it returns errors. */
export function compile(netlist: Netlist, options: CompileOptions = {}): CompileResult {
  const all = validateNetlist(netlist);
  const allowed = (e: NetlistError) =>
    options.allowUnconnected === true && UNCONNECTED.includes(e.code);
  const errors = all.filter((e) => !allowed(e));
  const warnings = all.filter(allowed);
  if (errors.length > 0) return { ok: false, errors };

  const f = new Flattener(netlist.chips ?? {});
  const top = new Map<string, number[]>();
  const inputs: CompiledPin[] = [];
  const outputs: CompiledPin[] = [];
  for (const p of netlist.inputs) {
    const bits = f.alloc(p.width, p.name);
    top.set(p.name, bits);
    inputs.push({ name: p.name, width: p.width, bits });
  }
  const rawOutputs: CompiledPin[] = [];
  for (const p of netlist.outputs) {
    const bits = f.alloc(p.width, p.name);
    top.set(p.name, bits);
    rawOutputs.push({ name: p.name, width: p.width, bits });
  }
  const topEndpoints = f.expand(netlist, top, '');

  const { rep, loopSignals } = resolveAliases(f.alias);
  if (loopSignals.length > 0) {
    const refs = [...new Set(loopSignals.map((s) => f.signalPaths[s]!))].sort();
    return {
      ok: false,
      errors: [
        err('combinational-loop', netlist.name, 'Some wires form a loop with no gate in it.', refs),
      ],
    };
  }
  for (const p of rawOutputs) outputs.push({ ...p, bits: p.bits.map((b) => rep[b]!) });
  const probes: Record<string, number[]> = {};
  for (const [name, bits] of topEndpoints) probes[name] = bits.map((b) => rep[b]!);

  // Topological sort of gates (Kahn). A gate depends on the gate that drives each of its inputs.
  const gateCount = f.gateOut.length;
  const driverGate = new Int32Array(f.alias.length).fill(-1);
  for (let g = 0; g < gateCount; g++) driverGate[f.gateOut[g]!] = g;
  const inA = new Int32Array(gateCount);
  const inB = new Int32Array(gateCount);
  const indegree = new Int32Array(gateCount);
  const dependents: number[][] = Array.from({ length: gateCount }, () => []);
  for (let g = 0; g < gateCount; g++) {
    inA[g] = rep[f.gateA[g]!]!;
    inB[g] = rep[f.gateB[g]!]!;
    for (const src of [inA[g]!, inB[g]!]) {
      const d = driverGate[src]!;
      if (d !== -1) {
        indegree[g]!++;
        dependents[d]!.push(g);
      }
    }
  }
  const order: number[] = [];
  const queue: number[] = [];
  for (let g = 0; g < gateCount; g++) if (indegree[g] === 0) queue.push(g);
  for (let qi = 0; qi < queue.length; qi++) {
    const g = queue[qi]!;
    order.push(g);
    for (const d of dependents[g]!) {
      indegree[d]!--;
      if (indegree[d] === 0) queue.push(d);
    }
  }
  const loopGates = gateCount - order.length;
  if (loopGates > 0 && options.sequential === true) {
    // Feedback is allowed: the gates that Kahn could not order follow, in gate index order.
    const placed = new Uint8Array(gateCount);
    for (const g of order) placed[g] = 1;
    for (let g = 0; g < gateCount; g++) if (!placed[g]) order.push(g);
  }
  if (order.length < gateCount) {
    return {
      ok: false,
      errors: [
        err(
          'combinational-loop',
          netlist.name,
          'The circuit has a loop: a gate output feeds back to its own input.',
          loopGatePaths(f, order, dependents, inA, inB, driverGate),
        ),
      ],
    };
  }

  // Pack gates in order and compute depth.
  const gates = new Int32Array(gateCount * 3);
  const gatePaths: string[] = [];
  const depthOf = new Int32Array(f.alias.length);
  for (let i = 0; i < order.length; i++) {
    const g = order[i]!;
    const a = inA[g]!;
    const b = inB[g]!;
    const out = f.gateOut[g]!;
    gates[i * 3] = a;
    gates[i * 3 + 1] = b;
    gates[i * 3 + 2] = out;
    gatePaths.push(f.gatePaths[g]!);
    depthOf[out] = 1 + Math.max(depthOf[a]!, depthOf[b]!);
  }
  let depth = 0;
  for (const p of outputs) for (const b of p.bits) depth = Math.max(depth, depthOf[b]!);

  return {
    ok: true,
    circuit: {
      name: netlist.name,
      signalCount: f.alias.length,
      inputs,
      outputs,
      gates,
      gatePaths,
      gateCount,
      depth,
      probes,
      warnings,
      loopGates,
    },
  };
}

/**
 * The gates on a loop. Kahn leaves the gates that are on a loop or downstream of one.
 * Removing, again and again, the gates that feed no remaining gate leaves the loop gates.
 */
function loopGatePaths(
  f: Flattener,
  sorted: number[],
  dependents: number[][],
  inA: Int32Array,
  inB: Int32Array,
  driverGate: Int32Array,
): string[] {
  const n = f.gateOut.length;
  const alive = new Uint8Array(n).fill(1);
  for (const g of sorted) alive[g] = 0;
  const outdeg = new Int32Array(n);
  for (let g = 0; g < n; g++) {
    if (!alive[g]) continue;
    for (const d of dependents[g]!) if (alive[d]) outdeg[g]!++;
  }
  const queue: number[] = [];
  for (let g = 0; g < n; g++) if (alive[g] && outdeg[g] === 0) queue.push(g);
  for (let qi = 0; qi < queue.length; qi++) {
    const g = queue[qi]!;
    alive[g] = 0;
    for (const src of [inA[g]!, inB[g]!]) {
      const d = driverGate[src]!;
      if (d !== -1 && alive[d]) {
        outdeg[d]!--;
        if (outdeg[d] === 0) queue.push(d);
      }
    }
  }
  const paths = new Set<string>();
  for (let g = 0; g < n; g++) if (alive[g]) paths.add(f.gatePaths[g]!);
  return [...paths].sort();
}
