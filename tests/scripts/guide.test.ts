import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildContent, checkContent, loadContent } from '../../scripts/lib/content.ts';

const content = loadContent(fileURLToPath(new URL('../../content', import.meta.url)));

describe('the Guide', () => {
  it('ships every chapter in order, each with sources', () => {
    const { guide } = buildContent(content).bundle;
    expect(guide.map((c) => c.id)[0]).toBe('gates');
    expect(guide.length).toBeGreaterThanOrEqual(10);
    for (const c of guide) expect(c.sources.length, c.id).toBeGreaterThan(0);
    // Every level with puzzles has a chapter.
    const levels = new Set(content.puzzles.map((e) => e.puzzle.level));
    for (const l of levels)
      expect(
        guide.some((c) => c.levels.includes(l)),
        l,
      ).toBe(true);
  });

  it('rejects a link to an unknown term or puzzle', () => {
    const broken = structuredClone(content);
    broken.guide[0]!.chapter.body += '\n\nSee [[flux capacitor]] and {{L99-nope}}.';
    expect(checkContent(broken).map((p) => p.message)).toEqual(
      expect.arrayContaining([
        '[[flux capacitor]] is not a Codex term.',
        '{{L99-nope}} is not a puzzle id.',
      ]),
    );
  });
});
