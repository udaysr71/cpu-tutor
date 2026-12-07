/**
 * Progress poster: one printable page with
 * the CPU diagram, rank, chips, levels and achievements. The browser prints it or saves it as PDF.
 */
import { puzzleProgress } from '../../core/progress.ts';
import { streakOf } from '../../core/streak.ts';
import { rankOf, xpOf } from '../../core/xp.ts';
import { CpuDie } from './CpuDie.tsx';
import { levelLabel } from './phases.ts';
import { profileLabel } from './profiles.ts';
import { ScreenHeader } from './ScreenHeader.tsx';
import { useGame } from './store.ts';

export function PosterScreen() {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const events = useGame((s) => s.events);
  const achievements = useGame((s) => s.achievements);
  const profile = useGame((s) => s.profile);
  const rank = rankOf(xpOf(progress));
  const streak = streakOf(events, bundle);
  const levels = [...new Set(bundle.puzzles.map((p) => p.level))];
  const chips = Object.keys(progress.chips).sort();
  return (
    <main className="map poster">
      <ScreenHeader
        title="Progress poster"
        back={{ label: 'Stats', to: { kind: 'stats' } }}
        className="no-print"
      >
        <button className="primary" onClick={() => window.print()}>
          Print or save as PDF
        </button>
      </ScreenHeader>
      <section className="poster-sheet" aria-label="Poster">
        <h2>
          {profileLabel(profile)} · {rank.name}
        </h2>
        <p>
          {rank.xp} XP · {chips.length} chips built · {achievements.length} achievements · longest
          review streak {streak.longest} days
        </p>
        <div className="poster-die">
          <CpuDie />
        </div>
        <h3>Levels</h3>
        <ul className="poster-levels">
          {levels.map((l) => {
            const ps = bundle.puzzles.filter((p) => p.level === l);
            const done = ps.filter((p) => puzzleProgress(progress, p.id).passed).length;
            return (
              <li key={l} className={done === ps.length ? 'done' : ''}>
                {levelLabel(l)}: {done} of {ps.length}
              </li>
            );
          })}
        </ul>
        <h3>Chips</h3>
        <p className="val">{chips.join(' · ') || 'none yet'}</p>
      </section>
    </main>
  );
}
