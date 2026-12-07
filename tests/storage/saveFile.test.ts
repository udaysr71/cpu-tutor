import { describe, expect, it } from 'vitest';
import type { EventPayload, GameEvent } from '../../src/core/events.ts';
import {
  canonicalJson,
  exportSave,
  MemoryStorage,
  parseSave,
  SaveFileError,
} from '../../src/storage/index.ts';
import { loadFixture } from '../helpers.ts';

const net = loadFixture('nor');
const attempt = (puzzle: string, status: 'pass' | 'fail'): EventPayload => ({
  type: 'attempt',
  puzzle,
  content_version: 1,
  status,
  stars: status === 'pass' ? 3 : 0,
  gate_count: 4,
  depth: 3,
  netlist: net,
  layout: { nodes: [{ id: 'n1', position: { x: 20, y: 40 } }], edges: [] },
});

async function sampleLog(): Promise<GameEvent[]> {
  const s = new MemoryStorage();
  await s.append({ type: 'puzzle_opened', puzzle: 'L01-nor' }, '2026-12-04T09:59:00.000Z');
  await s.append(attempt('L01-nor', 'fail'), '2026-12-04T10:00:00.000Z');
  await s.append(attempt('L01-nor', 'pass'), '2026-12-04T10:01:00.000Z');
  await s.append(
    { type: 'chip_packed', puzzle: 'L01-nor', name: 'NOR', netlist: net },
    '2026-12-04T10:02:00.000Z',
  );
  return s.load();
}

describe('memory storage', () => {
  it('numbers events from 1 and returns copies', async () => {
    const s = new MemoryStorage();
    const e = await s.append(attempt('L01-not', 'pass'), 't');
    expect(e.seq).toBe(1);
    (e as { puzzle: string }).puzzle = 'changed';
    expect((await s.load())[0]).toMatchObject({ puzzle: 'L01-not' });
    expect((await s.append(attempt('L01-not', 'pass'), 't')).seq).toBe(2);
  });
});

describe('save file', () => {
  it('round-trips exactly: export → import → export gives the identical file', async () => {
    const events = await sampleLog();
    const first = exportSave(events, 1);
    const parsed = parseSave(first, 1);
    expect(parsed.events).toEqual(events);
    const s = new MemoryStorage();
    await s.replaceAll(parsed.events);
    expect(exportSave(await s.load(), parsed.content_version)).toBe(first);
  });

  it('is canonical: key order and event order do not change the file', async () => {
    const events = await sampleLog();
    const shuffled = [...events]
      .reverse()
      .map((e) => Object.fromEntries(Object.entries(e).reverse()) as GameEvent);
    expect(exportSave(shuffled, 1)).toBe(exportSave(events, 1));
    expect(canonicalJson({ b: 1, a: { d: 2, c: [{ f: 1, e: 2 }] } })).toBe(
      '{\n  "a": {\n    "c": [\n      {\n        "e": 2,\n        "f": 1\n      }\n    ],\n    "d": 2\n  },\n  "b": 1\n}\n',
    );
  });

  it('rejects bad files with a clear message', async () => {
    const good = JSON.parse(exportSave(await sampleLog(), 1)) as Record<string, unknown>;
    const bad = (change: (f: Record<string, unknown>) => void) => {
      const f = structuredClone(good);
      change(f);
      return () => parseSave(JSON.stringify(f), 1);
    };
    expect(() => parseSave('{', 1)).toThrow(/not JSON/);
    expect(bad((f) => (f.format = 'x'))).toThrow(/not a CPU Tutor save/);
    expect(bad((f) => (f.version = 2))).toThrow(/version 2 is not supported/);
    expect(() => parseSave(JSON.stringify(good), 0)).toThrow(/Update the app first/);
    expect(bad((f) => ((f.events as GameEvent[])[1]!.seq = 5))).toThrow(/Event 2 must have seq 2/);
    expect(bad((f) => (((f.events as GameEvent[])[0] as { type: string }).type = 'cheat'))).toThrow(
      /unknown type "cheat"/,
    );
    expect(bad((f) => (f.events = 'none'))).toThrow(SaveFileError);
  });
});
