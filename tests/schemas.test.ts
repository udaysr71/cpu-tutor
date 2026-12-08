/**
 * The JSON schemas, checked with ajv: every netlist fixture matches the netlist schema,
 * the example puzzle matches the puzzle schema, and known-bad files are rejected.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { parse as parseYaml } from 'yaml';
import { IDENT_PATTERN, MAX_WIDTH, NETLIST_FORMAT, NETLIST_VERSION } from '../src/engine/index.ts';

const path = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const readJson = (rel: string): unknown => JSON.parse(readFileSync(path(rel), 'utf8'));

const netlistSchema = readJson('../schemas/netlist.schema.json') as {
  properties: Record<string, { const?: unknown }>;
  $defs: Record<
    string,
    { pattern?: string; maximum?: number; properties?: Record<string, { enum?: string[] }> }
  >;
};
const puzzleSchema = readJson('../schemas/puzzle.schema.json');

const ajv = new Ajv2020({ strict: true, strictRequired: false, allErrors: true }); // strictRequired flags "required" inside if/then, which is valid here;
const validateNetlist = ajv.compile(netlistSchema);
const validatePuzzle = ajv.compile(puzzleSchema as object);

const examplePuzzle = () =>
  parseYaml(readFileSync(path('../schemas/examples/L01-nor-min.yaml'), 'utf8')) as Record<
    string,
    unknown
  >;

describe('netlist schema', () => {
  it('agrees with the engine constants', () => {
    expect(netlistSchema.properties['format']?.const).toBe(NETLIST_FORMAT);
    expect(netlistSchema.properties['version']?.const).toBe(NETLIST_VERSION);
    expect(netlistSchema.$defs['ident']?.pattern).toBe(IDENT_PATTERN.source);
    expect(netlistSchema.$defs['width']?.maximum).toBe(MAX_WIDTH);
    expect(netlistSchema.$defs['part']?.properties?.['type']?.enum).toEqual([
      'NAND',
      'CONST',
      'SPLIT',
      'MERGE',
      'CHIP',
    ]);
  });

  const fixtures = readdirSync(path('./fixtures/netlists')).filter((f) => f.endsWith('.json'));
  for (const file of fixtures) {
    it(`accepts fixture ${file}`, () => {
      const ok = validateNetlist(readJson(`./fixtures/netlists/${file}`));
      expect(validateNetlist.errors ?? []).toEqual([]);
      expect(ok).toBe(true);
    });
  }

  it('rejects bad netlists', () => {
    const good = readJson('./fixtures/netlists/nor.json') as Record<string, unknown>;
    const bad = [
      { ...good, version: 2 },
      { ...good, extra: true },
      { ...good, inputs: [{ name: 'A', width: 33 }] },
      { ...good, inputs: [{ name: '1A', width: 1 }] },
      { ...good, parts: [{ id: 'n', type: 'NAND', chip: 'NOT' }] },
      { ...good, parts: [{ id: 'k', type: 'CONST' }] },
      { ...good, parts: [{ id: 's', type: 'SPLIT', width: 1 }] },
      { ...good, wires: [{ from: 'a.b.c', to: 'OUT' }] },
    ];
    for (const n of bad) expect(validateNetlist(n)).toBe(false);
  });
});

describe('puzzle schema', () => {
  it('has every puzzle type', () => {
    const s = puzzleSchema as { properties: { type: { enum: string[] } } };
    expect(s.properties.type.enum).toEqual([
      'build',
      'optimize',
      'predict',
      'debug',
      'trace',
      'explain',
      'program',
      'boss',
      'worked',
      'lesson',
    ]);
  });

  it('accepts the example puzzle', () => {
    const ok = validatePuzzle(examplePuzzle());
    expect(validatePuzzle.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });

  it('rejects a paid first hint, a missing solution, and boss fields on a normal puzzle', () => {
    const p = examplePuzzle();
    const hints = p['hints'] as { cost: number; text: string }[];
    const withoutSolution = { ...p };
    delete withoutSolution['solution'];
    const bad = [
      { ...p, hints: [{ ...hints[0]!, cost: 5 }, hints[1], hints[2]] },
      { ...p, hints: hints.slice(0, 2) },
      withoutSolution,
      { ...p, sections: [] },
      { ...p, id: 'nor min' },
      { ...p, tests: { mode: 'seeded_random', expected: 'OUT = A' } },
    ];
    for (const b of bad) expect(validatePuzzle(b)).toBe(false);
  });

  it('accepts a minimal boss with one section and a mastery check', () => {
    const p = examplePuzzle();
    const section = {
      id: 'nor',
      title: 'NOR section',
      brief: p['brief'],
      allowed_parts: p['allowed_parts'],
      pins: p['pins'],
      tests: p['tests'],
      hints: p['hints'],
      solution: p['solution'],
    };
    const question = {
      id: 'q',
      question: 'Which gate is universal?',
      choices: ['NAND', 'XOR'],
      answer: 0,
    };
    const boss = {
      id: 'L01-boss',
      content_version: 1,
      world: 1,
      level: 'L01',
      type: 'boss',
      title: 'Gate kit',
      brief: 'Build the gate kit.',
      concepts: ['universal-gate'],
      terms: ['NAND'],
      hints: p['hints'],
      sections: [section],
      mastery_check: [1, 2, 3, 4, 5].map((i) => ({ ...question, id: `q${i}` })),
      points: { pass: 10 },
    };
    const ok = validatePuzzle(boss);
    expect(validatePuzzle.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });
});
