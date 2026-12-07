import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/core/rng.ts';
import {
  compile,
  evaluate,
  grade,
  LiveSimulator,
  outputsOf,
  powerUp,
  sequentialBehavior,
  settle,
  type CompiledCircuit,
  type GradeSpec,
  type Netlist,
  type PinValues,
} from '../../src/engine/index.ts';
import { specOf } from '../../src/ui/game/unit.ts';
import { buildContent, loadContent } from '../../scripts/lib/content.ts';
import { loadFixture } from '../helpers.ts';

const content = loadContent(fileURLToPath(new URL('../../content', import.meta.url)));
const bundle = buildContent(content).bundle;
const ctx = { netlists: content.netlists };
const seq = (n: Netlist): CompiledCircuit => {
  const r = compile(n, { sequential: true });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.circuit;
};
const spec = (id: string) => specOf(bundle.puzzles.find((p) => p.id === id)!)! as GradeSpec;

/** Runs rows in order from power-up; returns the outputs and stability of each step. */
function play(c: CompiledCircuit, rows: PinValues[]) {
  const p = powerUp(c, rows[0]!);
  const out = [{ o: outputsOf(c, p.values), stable: p.stable }];
  for (const row of rows.slice(1)) {
    const s = settle(c, p.values, row);
    out.push({ o: outputsOf(c, p.values), stable: s.stable });
  }
  return out;
}

describe('sequential engine', () => {
  it('gives the same outputs as evaluate() for every circuit with no feedback', () => {
    const files = readdirSync(fileURLToPath(new URL('../../content/solutions', import.meta.url)))
      // Worlds 1 and 2: no feedback.
      .filter((f) => /^L0[1-6]-/.test(f))
      .map((f) => `solutions/${f}`);
    const rng = createRng(17);
    for (const file of files) {
      const n = content.netlists[file]!;
      const comb = compile(n);
      if (!comb.ok) throw new Error(file);
      const c = seq(n);
      expect(c.loopGates, file).toBe(0);
      const random = () =>
        Object.fromEntries(c.inputs.map((p) => [p.name, rng.int(0, 2 ** p.width - 1)]));
      const first = random();
      const state = powerUp(c, first);
      expect(state.stable, file).toBe(true);
      expect(outputsOf(c, state.values), file).toEqual(evaluate(comb.circuit, first));
      for (let i = 0; i < 12; i++) {
        const row = random();
        expect(settle(c, state.values, row).stable, file).toBe(true);
        expect(outputsOf(c, state.values), file).toEqual(evaluate(comb.circuit, row));
      }
    }
  });

  it('keeps the bit of an SR latch, and the latch oscillates when it leaves the forbidden state', () => {
    const c = seq(content.netlists['solutions/L07-sr.json']!);
    expect(c.loopGates).toBeGreaterThan(0);
    const steps = play(c, [
      { S: 0, R: 1 },
      { S: 0, R: 0 },
      { S: 1, R: 0 },
      { S: 0, R: 0 },
      { S: 1, R: 1 },
      { S: 0, R: 0 },
    ]);
    expect(steps.map((s) => `${s.o.Q}${s.o.QN}${s.stable ? '' : '~'}`)).toEqual([
      '01',
      '01',
      '10',
      '10',
      '11',
      expect.stringMatching(/~$/),
    ]);
  });

  it('powers up the same way every time (deterministic)', () => {
    const c = seq(content.netlists['solutions/L07-sr.json']!);
    const a = powerUp(c, { S: 0, R: 0 });
    const b = powerUp(c, { S: 0, R: 0 });
    expect(a).toEqual(b);
    expect(a.stable).toBe(true);
    expect(outputsOf(c, a.values)).toEqual({ Q: 1, QN: 0 });
  });

  it('still rejects a loop when the compile is not sequential', () => {
    const r = compile(content.netlists['solutions/L07-sr.json']!);
    expect(r.ok).toBe(false);
  });
});

describe('clocked grading', () => {
  it('passes the D latch built from chips, and names the known mistakes', () => {
    const s = spec('L07-dlatch');
    expect(grade(s, loadFixture('L07-dlatch-chips'), ctx).status).toBe('pass');
    const none = grade(s, content.netlists['wrong/L07-dlatch-no-enable.json']!, ctx);
    expect(none.status).toBe('fail');
    expect(none.misconceptions.map((m) => m.error_type)).toEqual(['latch-no-enable']);
    const one = grade(s, content.netlists['wrong/L07-dlatch-one-side.json']!, ctx);
    expect(one.misconceptions.map((m) => m.error_type)).toEqual(['latch-enable-one-side']);
  });

  it('fails a step that does not settle, and marks it', () => {
    const s: GradeSpec = {
      ...spec('L07-sr'),
      tests: {
        mode: 'clocked',
        vectors: [
          { inputs: { S: 1, R: 1 }, expected: { Q: 1 } },
          { inputs: { S: 0, R: 0 }, expected: {} },
        ],
      },
    };
    const r = grade(s, content.netlists['solutions/L07-sr.json']!, ctx);
    expect(r.status).toBe('fail');
    expect(r.tests!.firstFailure).toBe(1);
    expect(r.tests!.results[1]!.unstable).toBe(true);
  });

  it('grades the same circuit the same way twice (the state resets)', () => {
    const s = spec('L07-sr');
    const n = content.netlists['solutions/L07-sr.json']!;
    expect(grade(s, n, ctx)).toEqual(grade(s, n, ctx));
  });
});

describe('clock cycles', () => {
  it('runs each row as one cycle: the clock falls, the inputs change, the clock rises', () => {
    const c = seq(content.netlists['solutions/L07-dffe.json']!);
    const b = sequentialBehavior(c, 'CLK');
    b.reset!();
    expect(b.run({ D: 1, LOAD: 1 })).toEqual({ Q: 1 });
    expect(b.run({ D: 0, LOAD: 0 })).toEqual({ Q: 1 });
    expect(b.run({ D: 0, LOAD: 1 })).toEqual({ Q: 0 });
    expect(b.stable!()).toBe(true);
  });

  it('fails a toggle made from a latch: it oscillates while the clock is 1', () => {
    const boss = bundle.puzzles.find((p) => p.id === 'L07-boss')!;
    const s = specOf(boss.sections!.find((x) => x.id === 'toggle')!)! as GradeSpec;
    const r = grade(s, content.netlists['wrong/L07-toggle-latch.json']!, ctx);
    expect(r.status).toBe('fail');
    expect(r.tests!.results[r.tests!.firstFailure!]!.unstable).toBe(true);
    expect(r.misconceptions.map((m) => m.error_type)).toEqual(['latch-in-counter']);
  });

  it('rejects a row that names the clock, and a clock that is not an input', () => {
    const s = spec('L07-dffe');
    const bad = (tests: GradeSpec['tests']) => () =>
      grade({ ...s, tests }, content.netlists['solutions/L07-dffe.json']!, ctx);
    expect(
      bad({
        mode: 'clocked',
        clock: 'CLK',
        vectors: [{ inputs: { D: 1, LOAD: 1, CLK: 1 }, expected: {} }],
      }),
    ).toThrow(/names "CLK"/);
    expect(bad({ mode: 'clocked', clock: 'NOPE', vectors: [] })).toThrow(/must be a 1-bit input/);
  });
});

describe('live simulator with state', () => {
  const sr = content.netlists['solutions/L07-sr.json']!;
  const opts = { sequential: true };

  it('counts steps, steps back to the snapshot, and powers up again', () => {
    const sim = new LiveSimulator();
    let r = sim.run(sr, { S: 0, R: 1 }, opts);
    expect(r.time).toEqual({ tick: 0, stable: true, inputs: { S: 0, R: 1 } });
    expect(r.values.Q).toBe(0);
    r = sim.run(sr, { S: 0, R: 1 }, opts);
    expect(r.time!.tick).toBe(0); // same inputs: no new step
    sim.run(sr, { S: 1, R: 0 }, opts);
    r = sim.run(sr, { S: 0, R: 0 }, opts);
    expect(r.time!.tick).toBe(2);
    expect(r.values.Q).toBe(1);
    r = sim.run(sr, { S: 0, R: 0 }, { ...opts, action: 'back' });
    expect(r.time).toEqual({ tick: 1, stable: true, inputs: { S: 1, R: 0 } });
    r = sim.run(sr, { S: 0, R: 0 }, { ...opts, action: 'back' });
    expect(r.time!.tick).toBe(0);
    expect(r.values.Q).toBe(0);
    // Nothing more to step back to: the state stays.
    r = sim.run(sr, { S: 0, R: 1 }, { ...opts, action: 'back' });
    expect(r.time!.tick).toBe(0);
    sim.run(sr, { S: 1, R: 1 }, opts);
    r = sim.run(sr, { S: 0, R: 0 }, opts);
    expect(r.time!.stable).toBe(false);
    r = sim.run(sr, { S: 0, R: 0 }, { ...opts, action: 'reset' });
    expect(r.time).toEqual({ tick: 0, stable: true, inputs: { S: 0, R: 0 } });
  });

  it('ticks the clock: two steps, with the high step as a frame', () => {
    const dff = content.netlists['solutions/L07-dff.json']!;
    const sim = new LiveSimulator();
    sim.run(dff, { D: 1, CLK: 0 }, opts);
    const r = sim.run(dff, { D: 1, CLK: 0 }, { ...opts, action: 'tick', clock: 'CLK' });
    expect(r.time!.tick).toBe(2);
    expect(r.time!.frames).toEqual([
      { tick: 1, values: expect.objectContaining({ CLK: 1, Q: 1 }) },
    ]);
    expect(r.values.Q).toBe(1);
    expect(r.time!.inputs).toEqual({ D: 1, CLK: 0 });
    const back = sim.run(dff, { D: 1, CLK: 0 }, { ...opts, action: 'back' });
    expect(back.time!.inputs).toEqual({ D: 1, CLK: 1 });
  });

  it('has no time without the sequential option, and a loop is then an error', () => {
    const r = new LiveSimulator().run(sr, { S: 0, R: 0 });
    expect(r.time).toBeUndefined();
    expect(r.ok).toBe(false);
  });
});

describe('the datapath (World 4)', () => {
  it('runs R2 ← R0 + R1 on the datapath and names the known mistakes', () => {
    const s = spec('L11-datapath');
    expect(grade(s, content.netlists['solutions/L11-datapath.json']!, ctx).status).toBe('pass');
    const wrong = grade(s, content.netlists['wrong/L11-datapath-b-from-a.json']!, ctx);
    expect(wrong.status).toBe('fail');
    expect(wrong.misconceptions.map((m) => m.error_type)).toEqual(['alu-b-from-a']);
  });

  it('checks only the listed signals of a control word', () => {
    const boss = bundle.puzzles.find((p) => p.id === 'L11-boss')!;
    const s = specOf(boss.sections!.find((x) => x.id === 'word1')!)! as GradeSpec;
    expect(grade(s, content.netlists['solutions/L11-boss--word1.json']!, ctx).status).toBe('pass');
    const sub = grade(s, content.netlists['wrong/L11-word1-sub.json']!, ctx);
    expect(sub.status).toBe('fail');
    expect(sub.misconceptions.map((m) => m.error_type)).toEqual(['wrong-op-code']);
  });
});

describe('the CPU (L12)', () => {
  it('runs the hand-encoded program to HALT, and names a write in a fetch step', () => {
    const boss = bundle.puzzles.find((p) => p.id === 'L12-boss')!;
    const s = specOf(boss.sections!.find((x) => x.id === 'cpu')!)! as GradeSpec;
    expect(grade(s, content.netlists['solutions/L12-boss--cpu.json']!, ctx).status).toBe('pass');
    const wrong = grade(s, content.netlists['wrong/L12-cpu-write-in-fetch.json']!, ctx);
    expect(wrong.status).toBe('fail');
    expect(wrong.misconceptions.map((m) => m.error_type)).toEqual(['write-in-fetch']);
  });

  it('stops the control unit only on HALT in an execute step', () => {
    const c = seq(content.netlists['solutions/L12-control.json']!);
    const b = sequentialBehavior(c, 'CLK');
    b.reset!();
    const run = (HALT: number, RST: number) => b.run({ HALT, RST });
    expect(run(0, 1)).toEqual({ T: 0, H: 0 });
    expect(run(1, 0)).toEqual({ T: 1, H: 0 }); // HALT in a fetch step: ignored
    expect(run(1, 0)).toEqual({ T: 0, H: 1 });
    expect(run(0, 0)).toEqual({ T: 0, H: 1 });
  });
});
