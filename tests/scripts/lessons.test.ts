import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildContent, checkContent, loadContent } from '../../scripts/lib/content.ts';
import { deriveProgress, isOpen } from '../../src/core/progress.ts';
import type { GameEvent } from '../../src/core/events.ts';

const content = loadContent(fileURLToPath(new URL('../../content', import.meta.url)));
const { bundle } = buildContent(content);

describe('lessons', () => {
  it('open every level, with sources, and ship their diagrams', () => {
    const levels = [...new Set(bundle.puzzles.map((p) => p.level))];
    for (const l of levels) {
      const first = bundle.puzzles.find((p) => p.level === l)!;
      expect(first.type, l).toBe('lesson');
      expect(first.lesson!.sources.length, l).toBeGreaterThan(0);
      for (const svg of Object.values(first.lesson!.diagrams)) expect(svg).toMatch(/^<svg /);
    }
  });

  it('fail the build when a lesson does not teach a term, or a puzzle uses an untaught term', () => {
    const broken = structuredClone(content);
    const page = broken.lessons['lessons/L00.md']!;
    page.body = page.body.replace(/\[\[CMOS\]\]/g, 'CMOS');
    broken.puzzles.find((e) => e.puzzle.id === 'L01-not')!.puzzle.terms.push('flip-flop');
    const messages = checkContent(broken).map((p) => p.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        'L00-lesson: the lesson does not teach "CMOS": write it as [[CMOS]] or **CMOS** where you explain it.',
        'L01-not uses "flip-flop", but no lesson before it teaches it. Teach it in the lesson of L01.',
      ]),
    );
  });

  it('count as read for a save that played past them, so old saves keep their unlocks', () => {
    let seq = 0;
    const at = '2026-12-01T00:00:00.000Z';
    const pass = (puzzle: string): GameEvent =>
      ({
        type: 'attempt',
        seq: ++seq,
        at,
        puzzle,
        content_version: 1,
        status: 'pass',
        stars: 1,
        gate_count: 1,
        depth: 1,
      }) as GameEvent;
    const p = deriveProgress([pass('L01-not')], bundle);
    const and = bundle.puzzles.find((x) => x.id === 'L01-and')!;
    const l02 = bundle.puzzles.find((x) => x.id === 'L02-demorgan')!;
    expect(isOpen(and, p)).toBe(true);
    // A lesson of a later level is not read yet, so its puzzles wait for it.
    expect(isOpen(l02, p)).toBe(false);
  });
});
