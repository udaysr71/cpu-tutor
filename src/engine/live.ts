/**
 * Live simulation for the editor: evaluate the circuit the player is building, even when
 * some pins are not wired yet (they read 0 and come back as warnings).
 * Grading never uses this mode; it calls grade(), where unconnected pins are errors.
 *
 * Sequential mode (World 3) keeps the circuit state between input changes: each change is one
 * step, with a snapshot, so the player can step back. A circuit change powers it up again.
 */
import { compile, type CompiledCircuit } from './compile.ts';
import { evaluateSignals, readBits, type PinValues } from './evaluate.ts';
import { lintNetlist, type LintIssue } from './lint.ts';
import type { Netlist, NetlistError } from './netlist.ts';
import { powerUp, settle } from './sequential.ts';

export interface LiveTime {
  /** Steps since power-up. */
  tick: number;
  /** False if the last step did not settle (the circuit oscillates). */
  stable: boolean;
  /** The inputs of the current state (after a step back, the switches take these). */
  inputs: PinValues;
  /** Steps before the last one that this run made (a clock tick makes two), oldest first. */
  frames?: { tick: number; values: Record<string, number> }[];
}

export interface LiveResult {
  ok: boolean;
  errors: NetlistError[];
  warnings: NetlistError[];
  /** Value of every top-level endpoint ("A", "n1.out", "n1.a"). Empty if not ok. */
  values: Record<string, number>;
  gateCount: number | null;
  depth: number | null;
  /** Lint issues (src/engine/lint.ts), also when the circuit does not compile. */
  lint: LintIssue[];
  /** Sequential mode only. */
  time?: LiveTime;
}

export interface LiveOptions {
  /** Keep a state between runs, and allow feedback loops. */
  sequential?: boolean;
  /**
   * Sequential mode: go back one step, power up again, or tick the clock (two steps: the clock
   * input rises, then falls).
   */
  action?: 'back' | 'reset' | 'tick';
  /** The clock input pin, for 'tick'. */
  clock?: string;
}

/** Value of every probe ("A", "n1.out") in a state. */
function probeValues(c: CompiledCircuit, signals: Uint8Array): Record<string, number> {
  const values: Record<string, number> = {};
  for (const [name, bits] of Object.entries(c.probes)) values[name] = readBits(signals, bits);
  return values;
}

/** Most snapshots kept for stepping back. */
export const MAX_SNAPSHOTS = 200;

/** Compiles once per netlist text, so toggling an input does not recompile. */
export class LiveSimulator {
  private key = '';
  private compiled: { circuit: CompiledCircuit } | { errors: NetlistError[] } = { errors: [] };
  private lint: LintIssue[] = [];
  private state: Uint8Array | null = null;
  private stateInputs: PinValues = {};
  private stable = true;
  private tick = 0;
  private snapshots: { values: Uint8Array; inputs: PinValues; stable: boolean }[] = [];

  run(netlist: Netlist, inputs: PinValues, options: LiveOptions = {}): LiveResult {
    const sequential = options.sequential === true;
    const key = `${sequential ? 'S' : 'C'}${JSON.stringify(netlist)}`;
    if (key !== this.key) {
      this.key = key;
      const r = compile(netlist, { allowUnconnected: true, sequential });
      this.compiled = r.ok ? { circuit: r.circuit } : { errors: r.errors };
      this.lint = lintNetlist(netlist, r.ok ? r.circuit.warnings : r.errors);
      this.state = null;
    }
    if (!('circuit' in this.compiled)) {
      this.state = null;
      return {
        ok: false,
        errors: this.compiled.errors,
        warnings: [],
        values: {},
        gateCount: null,
        depth: null,
        lint: this.lint,
      };
    }
    const c = this.compiled.circuit;
    // Clamp input values to their width so a stale value never throws.
    const safe: PinValues = {};
    for (const p of c.inputs) safe[p.name] = (inputs[p.name] ?? 0) % 2 ** p.width;
    let signals: Uint8Array;
    let time: LiveTime | undefined;
    if (!sequential) signals = evaluateSignals(c, safe);
    else {
      const frames: { tick: number; values: Uint8Array }[] = [];
      signals = this.step(c, safe, options, frames);
      time = { tick: this.tick, stable: this.stable, inputs: { ...this.stateInputs } };
      if (frames.length > 0)
        time.frames = frames.map((f) => ({ tick: f.tick, values: probeValues(c, f.values) }));
    }
    const values = probeValues(c, signals);
    return {
      ok: true,
      errors: [],
      warnings: c.warnings,
      values,
      gateCount: c.gateCount,
      depth: c.depth,
      lint: this.lint,
      ...(time ? { time } : {}),
    };
  }

  private step(
    c: CompiledCircuit,
    inputs: PinValues,
    options: LiveOptions,
    frames: { tick: number; values: Uint8Array }[],
  ): Uint8Array {
    const action = options.action;
    const clock = options.clock;
    if (
      action === 'tick' &&
      clock !== undefined &&
      this.state !== null &&
      c.inputs.some((p) => p.name === clock && p.width === 1)
    ) {
      this.advance(c, { ...inputs, [clock]: 1 });
      frames.push({ tick: this.tick, values: this.state.slice() });
      this.advance(c, { ...inputs, [clock]: 0 });
      return this.state;
    }
    const back = action === 'back' ? this.snapshots.pop() : undefined;
    if (back) {
      this.state = back.values;
      this.stateInputs = back.inputs;
      this.stable = back.stable;
      this.tick--;
    } else if (this.state === null || action === 'reset') {
      const r = powerUp(c, inputs);
      this.state = r.values;
      this.stateInputs = inputs;
      this.stable = r.stable;
      this.tick = 0;
      this.snapshots = [];
    } else if (JSON.stringify(inputs) !== JSON.stringify(this.stateInputs)) {
      this.advance(c, inputs);
    }
    return this.state;
  }

  /** One step: keep a snapshot, apply the inputs and settle. */
  private advance(c: CompiledCircuit, inputs: PinValues): void {
    const state = this.state!;
    this.snapshots.push({ values: state.slice(), inputs: this.stateInputs, stable: this.stable });
    if (this.snapshots.length > MAX_SNAPSHOTS) this.snapshots.shift();
    this.stable = settle(c, state, inputs).stable;
    this.stateInputs = inputs;
    this.tick++;
  }
}
