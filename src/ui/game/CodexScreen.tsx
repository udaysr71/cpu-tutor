/**
 * The Codex: every term the player has met, with its one-sentence
 * definition from content/codex.yaml, grouped by level. Search by term or definition. A term is
 * met when the player first opens a puzzle that names it (src/core/codex.ts).
 */
import { useState } from 'react';
import { metTerms, searchCodex } from '../../core/codex.ts';
import { isOpen } from '../../core/progress.ts';
import { LEVEL_NAMES } from './phases.ts';
import { useGame } from './store.ts';
import { ScreenHeader } from './ScreenHeader.tsx';
import { Notebook } from './Notebook.tsx';

export function CodexScreen() {
  const bundle = useGame((s) => s.bundle)!;
  const events = useGame((s) => s.events);
  const progress = useGame((s) => s.progress);
  const open = useGame((s) => s.open);
  const [query, setQuery] = useState('');
  const met = metTerms(events, bundle);
  const shown = searchCodex(met, query).sort((a, b) =>
    a.level !== b.level
      ? a.level < b.level
        ? -1
        : 1
      : a.term.toLowerCase() < b.term.toLowerCase()
        ? -1
        : 1,
  );
  const levels = [...new Set(shown.map((t) => t.level))];
  const puzzle = (id: string) => bundle.puzzles.find((p) => p.id === id);

  return (
    <main className="map codex-screen">
      <ScreenHeader title="Codex" />
      <p className="note">
        {met.length} of {bundle.codex.length} terms met. Open a puzzle to meet its terms.
      </p>
      <label className="codex-search">
        Search the Codex
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="For example: decoder"
        />
      </label>
      {met.length > 0 && shown.length === 0 && (
        <p className="note">No term you met matches "{query.trim()}".</p>
      )}
      {levels.map((level) => (
        <section key={level} className="codex-level" aria-label={`${level} terms`}>
          <h2>
            {level} · {LEVEL_NAMES[level] ?? level}
          </h2>
          <dl className="codex-list">
            {shown
              .filter((t) => t.level === level)
              .map((t) => {
                const p = puzzle(t.puzzle);
                return (
                  <div key={t.term} className="codex-entry">
                    <dt>{t.term}</dt>
                    <dd>
                      <p>{t.definition}</p>
                      {p && (
                        <button
                          className="link"
                          disabled={!isOpen(p, progress)}
                          onClick={() => open({ kind: 'puzzle', id: p.id })}
                        >
                          {p.type === 'lesson' ? 'Read the lesson: ' : 'Open '}
                          {p.title}
                        </button>
                      )}
                      <Notebook noteKey={`term:${t.term}`} label={`My note on ${t.term}`} />
                    </dd>
                  </div>
                );
              })}
          </dl>
        </section>
      ))}
    </main>
  );
}
