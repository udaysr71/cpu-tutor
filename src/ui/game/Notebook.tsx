/**
 * The notebook: a private note on a puzzle or a Codex term. Notes are
 * events in the log, so the save file carries them; the Anki export adds a puzzle's note to the
 * answers of its cards. A note changes no result.
 */
import { useState } from 'react';
import { notesOf } from '../../core/events.ts';
import { useGame } from './store.ts';

export function Notebook({ noteKey, label }: { noteKey: string; label: string }) {
  const events = useGame((s) => s.events);
  const record = useGame((s) => s.record);
  const saved = notesOf(events)[noteKey] ?? '';
  const [text, setText] = useState(saved);
  const changed = text !== saved;
  return (
    <details className="notebook" open={saved !== '' ? true : undefined}>
      <summary>{label}</summary>
      <textarea
        aria-label={label}
        value={text}
        maxLength={4000}
        rows={3}
        onChange={(e) => setText(e.target.value)}
      />
      <button
        disabled={!changed}
        onClick={() => void record({ type: 'note_written', key: noteKey, text })}
      >
        {changed ? 'Save note' : 'Saved'}
      </button>
    </details>
  );
}
