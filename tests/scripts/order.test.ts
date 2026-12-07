import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildContent, loadContent, puzzleOrder } from '../../scripts/lib/content.ts';
import { orderIssues } from '../../scripts/lib/order.ts';

const content = loadContent(fileURLToPath(new URL('../../content', import.meta.url)));

describe('teaching order', () => {
  it('has no item before what it needs, in levels and in the Guide', () => {
    expect(orderIssues(buildContent(content).bundle)).toEqual([]);
  });

  it('puts puzzles that open together by order, then by id', () => {
    const ids = puzzleOrder([
      { id: 'L01-a' },
      { id: 'L02-z', requires: ['L01-a'], order: 1 },
      { id: 'L02-y', requires: ['L01-a'], order: 2 },
      { id: 'L02-x', requires: ['L01-a'], order: 2 },
    ]);
    expect(ids).toEqual(['L01-a', 'L02-z', 'L02-x', 'L02-y']);
  });
});
