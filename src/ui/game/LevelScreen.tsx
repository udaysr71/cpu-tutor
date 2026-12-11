/**
 * Level complete: what a finished level gave the player: stars,
 * XP, the chips built, the terms met, personal bests and the real-world notes.
 */
import { puzzleProgress, unitKey } from '../../core/progress.ts';
import { levelLabel } from './phases.ts';
import { ScreenHeader } from './ScreenHeader.tsx';
import { LessonLink } from './LessonText.tsx';
import { hasStars, Stars } from './common.tsx';
import { useGame } from './store.ts';

export function LevelScreen({ level }: { level: string }) {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const open = useGame((s) => s.open);
  const puzzles = bundle.puzzles.filter((p) => p.level === level);
  const ids = new Set(puzzles.map((p) => p.id));
  const xp = progress.expected
    .filter((e) => e.amount > 0 && e.puzzle !== undefined && ids.has(e.puzzle))
    .reduce((n, e) => n + e.amount, 0);
  const units = puzzles.flatMap((p) =>
    p.sections
      ? p.sections.map((s) => ({
          key: unitKey(p.id, s.id),
          title: `${p.title}: ${s.title}`,
          id: p.id,
          starred: hasStars(p, s.id),
        }))
      : [{ key: p.id, title: p.title, id: p.id, starred: hasStars(p) }],
  );
  const starred = units.filter((u) => u.starred);
  const stars = starred.reduce((n, u) => n + (progress.puzzles[u.key]?.bestStars ?? 0), 0);
  const chips = puzzles.flatMap((p) => (p.unlocks_part ? [p.unlocks_part] : []));
  const terms = [...new Set(puzzles.flatMap((p) => p.terms))];
  const notes = puzzles.filter((p) => p.real_world);
  const cards = puzzles.flatMap((p) => p.cards ?? []).length;
  return (
    <main className="map level-screen">
      <ScreenHeader title={levelLabel(level)} />
      <section aria-label="Level results">
        <p>
          {starred.length > 0 ? `${stars} of ${starred.length * 3} stars · ` : ''}
          {xp} points from this level
          {chips.length > 0 && ` · chips: ${chips.join(', ')}`}
        </p>
        <table className="level-table">
          <thead>
            <tr>
              <th>Puzzle</th>
              <th>Result</th>
              <th>Best</th>
            </tr>
          </thead>
          <tbody>
            {units.map((u) => {
              const pp = progress.puzzles[u.key];
              return (
                <tr key={u.key}>
                  <td>
                    <button className="link" onClick={() => open({ kind: 'puzzle', id: u.id })}>
                      {u.title}
                    </button>
                  </td>
                  <td>
                    {u.starred ? <Stars n={pp?.bestStars ?? 0} /> : pp?.passed ? 'Passed' : '–'}
                  </td>
                  <td>
                    {pp?.bestGates !== null && pp?.bestGates !== undefined
                      ? `${pp.bestGates} NAND`
                      : pp?.passed
                        ? 'passed'
                        : 'not passed'}
                    {pp?.assisted ? ' · assisted' : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <section aria-label="New terms">
        <h2>New terms</h2>
        <p>{terms.join(', ')}</p>
        <button onClick={() => open({ kind: 'codex' })}>Open the Codex</button>{' '}
        <LessonLink level={level} />
      </section>
      <section aria-label="In real computers">
        <h2>In real computers</h2>
        <ul>
          {notes.map((p) => (
            <li key={p.id}>{p.real_world}</li>
          ))}
        </ul>
      </section>
      <p>
        This level added {cards} review cards.{' '}
        <button onClick={() => open({ kind: 'review' })}>Review</button>
      </p>
      {puzzleProgress(progress, puzzles.at(-1)?.id ?? '').passed && (
        <p className="note">
          Next:{' '}
          {levelLabel(
            bundle.puzzles.find((p) => !ids.has(p.id) && p.level > level)?.level ?? level,
          )}
        </p>
      )}
    </main>
  );
}
