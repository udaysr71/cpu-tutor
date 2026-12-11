/**
 * The CPU die: a chip package with one region per phase. A region
 * fills as its puzzles pass. It answers "What am I building?" on the map.
 */
import { isOpen, puzzleProgress } from '../../core/progress.ts';
import { useGame } from './store.ts';
import { PHASES, phaseOf } from './phases.ts';

export function CpuDie() {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const regions = PHASES.map((ph) => {
    const all = bundle.puzzles.filter((p) => phaseOf(p.level) === ph);
    const ps = all.filter((p) => p.type !== 'lesson');
    const done = ps.filter((p) => puzzleProgress(progress, p.id).passed).length;
    // A region not reached yet is an outline: the die is the map of what is coming.
    const reached = all.some((p) => isOpen(p, progress)) || done > 0;
    return { name: ph.name, done, total: ps.length, reached };
  });
  const built = regions.reduce((n, r) => n + r.done, 0);
  const total = regions.reduce((n, r) => n + r.total, 0);
  return (
    <figure className="cpu-die" aria-label="Your CPU">
      <div className="die-pins top" aria-hidden="true" />
      <div className="die-body">
        <div className="die-mark">
          <span>Your CPU</span>
          <span className="die-sub">
            {built} of {total} puzzles solved
          </span>
        </div>
        <ul className="die-regions">
          {regions.map((r) => {
            const pct = r.total === 0 ? 0 : Math.round((100 * r.done) / r.total);
            return (
              <li
                key={r.name}
                className={`die-region ${r.total === 0 || !r.reached ? 'soon' : ''} ${pct === 100 ? 'full' : ''}`}
                title={
                  r.total === 0
                    ? `${r.name}: no puzzles yet`
                    : r.reached
                      ? `${r.name}: ${r.done} of ${r.total} solved`
                      : `${r.name}: opens later`
                }
              >
                <span className="die-fill" style={{ height: `${pct}%` }} />
                <span className="die-name">{r.name}</span>
                <span className="die-count">
                  {r.total === 0
                    ? 'No puzzles yet'
                    : r.reached
                      ? `${r.done} of ${r.total}`
                      : 'Coming up'}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="die-pins bottom" aria-hidden="true" />
    </figure>
  );
}
