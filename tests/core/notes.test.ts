import { describe, expect, it } from 'vitest';
import { ankiExport } from '../../src/core/anki.ts';
import { notesOf, type GameEvent } from '../../src/core/events.ts';

describe('notebook', () => {
  it('keeps the newest note of each key; an empty note deletes it', () => {
    const log = [
      { type: 'note_written', key: 'puzzle:L01-not', text: 'one NAND', seq: 1, at: 't' },
      { type: 'note_written', key: 'term:NAND', text: 'universal', seq: 2, at: 't' },
      { type: 'note_written', key: 'puzzle:L01-not', text: 'tie the inputs', seq: 3, at: 't' },
      { type: 'note_written', key: 'term:NAND', text: ' ', seq: 4, at: 't' },
    ] as GameEvent[];
    expect(notesOf(log)).toEqual({ 'puzzle:L01-not': 'tie the inputs' });
  });

  it('adds a note under the answer in the Anki export', () => {
    const card = { id: 'L01-x', type: 'definition' as const, front: 'Q', back: 'A' };
    expect(ankiExport([card], () => 'mine')).toContain('"A<br><br>My note: mine"');
  });
});
