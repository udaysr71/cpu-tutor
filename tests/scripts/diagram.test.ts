import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildContent, diagramProblems, loadContent, TEXT_ART } from '../../scripts/lib/content.ts';

const content = loadContent(fileURLToPath(new URL('../../content', import.meta.url)));
const ok = '<svg viewBox="0 0 10 10"><line class="wire" x1="0" y1="0" x2="10" y2="10"/></svg>';

describe('diagrams', () => {
  it('accepts a plain SVG that takes its colours from classes', () => {
    expect(diagramProblems(ok)).toEqual([]);
    expect(diagramProblems('<svg viewBox="0 0 1 1"><path fill="none" d="M0 0"/></svg>')).toEqual(
      [],
    );
  });

  it('rejects scripts, handlers, links, styles, fixed colours and a missing viewBox', () => {
    expect(diagramProblems('<svg><g/></svg>')).toHaveLength(1);
    expect(diagramProblems('<svg viewBox="0 0 1 1"><script>x()</script></svg>')).toHaveLength(1);
    expect(diagramProblems('<svg viewBox="0 0 1 1" onload="x()"></svg>')).toHaveLength(1);
    expect(
      diagramProblems('<svg viewBox="0 0 1 1"><a href="https://x.y">x</a></svg>'),
    ).toHaveLength(1);
    expect(diagramProblems('<svg viewBox="0 0 1 1"><line stroke="#000"/></svg>')).toHaveLength(1);
    expect(diagramProblems('<svg viewBox="0 0 1 1"><line style="stroke:red"/></svg>')).toHaveLength(
      1,
    );
  });

  it('finds box-drawing text art', () => {
    expect(TEXT_ART.test('battery ──┬── A')).toBe(true);
    expect(TEXT_ART.test('Cycle:  1    2    3')).toBe(false);
  });

  it('ships every named diagram inside the bundle, and no figure draws with box characters', () => {
    const { bundle } = buildContent(content);
    const sw = bundle.puzzles.find((p) => p.id === 'L00-switches')!;
    expect(sw.worksheet?.diagram?.svg).toMatch(/^<svg /);
    expect(sw.worksheet?.diagram?.alt.length).toBeGreaterThan(20);
    for (const p of bundle.puzzles)
      for (const w of [p.worksheet, ...(p.sections ?? []).map((s) => s.worksheet)])
        expect(TEXT_ART.test(w?.figure ?? ''), p.id).toBe(false);
  });
});
