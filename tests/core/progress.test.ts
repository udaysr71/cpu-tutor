import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { chipLibrary, packChip, usedChips } from '../../src/core/chips.ts';
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import { answerHash } from '../../src/core/mastery.ts';
import { canPack, deriveProgress, isOpen, puzzleProgress } from '../../src/core/progress.ts';
import {
  grade,
  gradeProgram,
  gradeWorksheet,
  displayAnswer,
  isProgramUnit,
  type Netlist,
  type ProgramSpec,
  type Puzzle,
} from '../../src/engine/index.ts';
import { buildContent, loadContent } from '../../scripts/lib/content.ts';
import { rankOf } from '../../src/core/xp.ts';

const root = fileURLToPath(new URL('../../content', import.meta.url));
const content = loadContent(root);
const bundle = buildContent(content).bundle;
const source = (id: string) => content.puzzles.find((e) => e.puzzle.id === id)!.puzzle as Puzzle;

let seq = 0;
const ev = (p: EventPayload): GameEvent => ({ ...p, seq: ++seq, at: `t${seq}` });

/** The reference solution, but every chip comes from the player's parts bin, as in the app. */
function withPlayerChips(n: Netlist, events: GameEvent[]): Netlist {
  const used = n.parts.flatMap((p) => (p.type === 'CHIP' ? [p.chip] : []));
  const lib = usedChips(used, chipLibrary(deriveProgress(events).chips));
  const out: Netlist = { ...n };
  delete out.chips;
  if (used.length > 0) out.chips = lib;
  return out;
}

describe('progress from the event log', () => {
  it('plays Worlds 1 to 3 in order: each solution passes with the chips packed before it', () => {
    seq = 0;
    const events: GameEvent[] = [];
    expect(bundle.puzzles.map((p) => p.id)).toEqual([
      'L00-lesson',
      'L00-switches',
      'L00-bits',
      'L00-cmos',
      'L01-lesson',
      'L01-not',
      'L01-and',
      'L01-or',
      'L01-nor',
      'L01-xor',
      'L02-lesson',
      'L02-demorgan',
      'L02-sop',
      'L02-xnor',
      'L02-boss',
      'L03-lesson',
      'L03-mux2',
      'L03-demux2',
      'L03-dec2',
      'L03-enc4',
      'L03-boss',
      'L04-lesson',
      'L04-msb',
      'L04-zext',
      'L04-ones',
      'L04-swap',
      'L04-boss',
      'L05-lesson',
      'L05-half',
      'L05-full',
      'L05-add4',
      'L05-add8',
      'L05-inc',
      'L05-boss',
      'L05-cla',
      'L05-fix',
      'L06-lesson',
      'L06-shl',
      'L06-shr',
      'L06-asr',
      'L06-rol',
      'L06-mux8',
      'L06-boss',
      'L07-lesson',
      'L07-sr',
      'L07-dlatch',
      'L07-dff',
      'L07-dffe',
      'L07-boss',
      'L07-fix',
      'L08-lesson',
      'L08-reg8',
      'L08-bus4',
      'L08-count4',
      'L08-sipo',
      'L08-boss',
      'L09-lesson',
      'L09-gray',
      'L09-ring',
      'L09-mealy',
      'L09-boss',
      'L10-lesson',
      'L10-ram4',
      'L10-regfile',
      'L10-boss',
      'L11-lesson',
      'L11-alu',
      'L11-datapath',
      'L11-fetch',
      'L11-boss',
      'L12-lesson',
      'L12-decode',
      'L12-control',
      'L12-boss',
      'L12-fix',
      'L13-lesson',
      'L13-branch',
      'L13-fix',
      'L13-sum',
      'L13-max',
      'L13-boss',
      'L14-lesson',
      'L14-sp',
      'L14-copy',
      'L14-reverse',
      'L14-boss',
      'L15-lesson',
      'L15-bits',
      'L15-symtab',
      'L15-disasm',
      'L15-boss',
      'L16-lesson',
      'L16-seg7',
      'L16-echo',
      'L16-wait',
      'L16-irq',
      'L16-boss',
      'L17-lesson',
      'L17-max',
      'L17-perf',
      'L17-boss',
      'L17-tests',
      'L18-lesson',
      'L18-stages',
      'L18-hazard',
      'L18-forward',
      'L18-predict',
      'L18-boss',
      'L18-btb',
      'L18-fix',
      'L19-lesson',
      'L19-split',
      'L19-hit',
      'L19-trace',
      'L19-rows',
      'L19-vm',
      'L19-boss',
      'L19-clocked',
      'L19-order',
      'L19-tlb',
      'L20-lesson',
      'L20-dual',
      'L20-rename',
      'L20-threads',
      'L20-boss',
      'L20-atomic',
      'L20-loads',
      'L20-rob',
      'L21-lesson',
      'L21-mul4',
      'L21-mac',
      'L21-neuron',
      'L21-neuron-mac',
      'L21-quant',
      'L21-memory',
      'L21-boss',
      'L21-power',
      'L22-lesson',
      'L22-verilog',
      'L22-float',
      'L22-sidechannel',
      'L22-syscall',
      'L22-review',
    ]);
    for (const p of bundle.puzzles) {
      expect(isOpen(p, deriveProgress(events, bundle)), p.id).toBe(true);
      const src = source(p.id);
      const units = src.sections
        ? src.sections.map((sec) => ({ section: sec.id as string | undefined, spec: sec }))
        : [{ section: undefined, spec: src }];
      for (const { section, spec } of units) {
        if (spec.worksheet) {
          const answers = Object.fromEntries(
            spec.worksheet.fields.map((f) => [f.id, displayAnswer(f)]),
          );
          const shipped = section ? p.sections!.find((x) => x.id === section)! : p;
          const lockId = section ? `${p.id}--${section}` : p.id;
          const r = gradeWorksheet(shipped.worksheet!, answers, bundle.solution_salt, lockId);
          expect(r.status, lockId).toBe('pass');
          events.push(
            ev({
              type: 'attempt',
              puzzle: p.id,
              ...(section ? { section } : {}),
              content_version: 1,
              status: r.status,
              stars: r.stars,
              gate_count: null,
              depth: null,
              answers,
            }),
          );
          continue;
        }
        if (isProgramUnit(spec)) {
          const program = content.programs[spec.solution!.program!]!;
          const r = gradeProgram(spec as ProgramSpec, program, {
            netlists: bundle.netlists,
            programs: bundle.programs,
          });
          const label = section ? `${p.id}#${section}` : p.id;
          expect(r.status, label).toBe('pass');
          events.push(
            ev({
              type: 'attempt',
              puzzle: p.id,
              ...(section ? { section } : {}),
              content_version: 1,
              status: r.status,
              stars: r.stars,
              gate_count: null,
              depth: null,
              program,
            }),
          );
          continue;
        }
        const netlist = withPlayerChips(content.netlists[spec.solution!.circuit!]!, events);
        const r = grade(
          spec as Puzzle & Required<Pick<Puzzle, 'pins' | 'tests' | 'allowed_parts'>>,
          netlist,
          { netlists: bundle.netlists },
        );
        const label = section ? `${p.id}#${section}` : p.id;
        expect(r.status, label).toBe('pass');
        expect(r.stars, label).toBeGreaterThan(0);
        events.push(
          ev({
            type: 'attempt',
            puzzle: p.id,
            ...(section ? { section } : {}),
            content_version: 1,
            status: r.status,
            stars: r.stars,
            gate_count: r.gateCount,
            depth: r.depth,
            netlist,
          }),
        );
      }
      if (p.mastery_check) {
        const answers = p.mastery_check.map((q) =>
          q.choices.findIndex(
            (_, i) => answerHash(bundle.solution_salt, p.id, q.id, i) === q.answer_hash,
          ),
        );
        events.push(ev({ type: 'mastery_answered', puzzle: p.id, answers }));
      }
      expect(puzzleProgress(deriveProgress(events, bundle), p.id).passed, p.id).toBe(true);
      if (p.unlocks_part) {
        expect(canPack(p, deriveProgress(events))).toBe(true);
        const last = events.at(-1)!;
        if (last.type !== 'attempt') throw new Error('no attempt to pack');
        events.push(
          ev({ type: 'chip_packed', puzzle: p.id, name: p.unlocks_part, netlist: last.netlist! }),
        );
        expect(canPack(p, deriveProgress(events))).toBe(false);
      }
    }
    const progress = deriveProgress(events, bundle);
    // The whole course reaches the top rank.
    expect(rankOf(progress).name).toBe('Architect');
    expect(Object.keys(progress.chips).sort()).toEqual([
      'ADD4',
      'ADD8',
      'ALU',
      'AND',
      'BP2',
      'BRANCH',
      'BUS4',
      'CTRL',
      'DATAPATH',
      'DEC2',
      'DECODE',
      'DEMUX',
      'DFF',
      'DFFE',
      'DLATCH',
      'DUAL',
      'FA',
      'FWD',
      'HITU',
      'INC',
      'MAC',
      'MUL4',
      'MUX',
      'MUX8',
      'NOR',
      'NOT',
      'OR',
      'RAM4',
      'REG8',
      'REGFILE',
      'SEG7',
      'SHL',
      'SHR',
      'SPU',
      'SR',
      'XNOR',
      'XOR',
    ]);
    expect(progress.rejected).toEqual([]);
  });

  it('locks a puzzle until the puzzles it requires pass', () => {
    const xor = bundle.puzzles.find((p) => p.id === 'L01-xor')!;
    expect(isOpen(xor, deriveProgress([]))).toBe(false);
  });

  it('counts runs and failed runs, keeps the best stars and fewest gates', () => {
    seq = 0;
    const n = content.netlists['solutions/L01-not.json']!;
    const a = (status: 'pass' | 'fail' | 'invalid', stars: number, gates: number | null) =>
      ev({
        type: 'attempt',
        puzzle: 'L01-not',
        content_version: 1,
        status,
        stars,
        gate_count: gates,
        depth: 1,
        netlist: n,
      });
    const p = puzzleProgress(
      deriveProgress([
        a('fail', 0, 2),
        a('pass', 2, 2),
        a('invalid', 0, null),
        a('pass', 3, 1),
        a('pass', 1, 3),
      ]),
      'L01-not',
    );
    expect(p).toMatchObject({
      passed: true,
      bestStars: 3,
      bestGates: 1,
      runs: 5,
      failedRuns: 1,
      invalidRuns: 1,
    });
    expect(p.last?.seq).toBe(5);
    expect(p.lastPass?.stars).toBe(1);
  });

  it('is the same for the same log, in any stored order', () => {
    seq = 0;
    const n = content.netlists['solutions/L01-not.json']!;
    const log = [
      ev({
        type: 'attempt',
        puzzle: 'L01-not',
        content_version: 1,
        status: 'pass',
        stars: 3,
        gate_count: 1,
        depth: 1,
        netlist: n,
      }),
      ev({ type: 'chip_packed', puzzle: 'L01-not', name: 'NOT', netlist: n }),
    ];
    expect(deriveProgress([...log].reverse())).toEqual(deriveProgress(log));
  });
});

describe('chips', () => {
  it('packs a netlist and keeps the chips it uses', () => {
    const nor = content.netlists['solutions/L01-nor.json']!;
    const chip = packChip('NOR', 'L01-nor', nor);
    expect(chip.inputs.map((p) => p.name)).toEqual(['A', 'B']);
    expect(Object.keys(chip.library).sort()).toEqual(['NOT', 'OR']);
    expect(Object.keys(usedChips(['NOR'], chipLibrary({ NOR: chip }))).sort()).toEqual([
      'NOR',
      'NOT',
      'OR',
    ]);
  });

  it('prefers the parts-bin chip over an older packed copy of the same name', () => {
    const not = packChip('NOT', 'L01-not', content.netlists['solutions/L01-not.json']!);
    const or = packChip('OR', 'L01-or', content.netlists['solutions/L01-or.json']!);
    const lib = chipLibrary({ NOT: not, OR: or });
    expect(lib.NOT).toBe(not.def);
    expect(lib.OR).toBe(or.def);
  });
});
