/**
 * The player's chips from NAND up, with their gate counts and the chips each one is made of
 * (game designer review #6). The end of the course shows all of them; a world clear shows the
 * chips of that world. The player's own work is the celebration.
 */
import { puzzleProgress } from '../../core/progress.ts';
import { useGame } from './store.ts';
import { PHASES } from './phases.ts';

export function ChipTree({ world }: { world?: number }) {
  const bundle = useGame((s) => s.bundle)!;
  const progress = useGame((s) => s.progress);
  const order = new Map(bundle.puzzles.map((p, i) => [p.id, i]));
  const worldOf = new Map(bundle.puzzles.map((p) => [p.id, p.world]));
  const chips = Object.values(progress.chips)
    .filter((c) => !c.loaner && (world === undefined || worldOf.get(c.puzzle) === world))
    .sort((a, b) => (order.get(a.puzzle) ?? 0) - (order.get(b.puzzle) ?? 0));
  if (chips.length === 0) return null;
  const worlds = [...new Set(chips.map((c) => worldOf.get(c.puzzle) ?? 0))];
  return (
    <div className="chip-tree">
      {worlds.map((w) => (
        <section key={w} aria-label={`World ${w} chips`}>
          {world === undefined && (
            <h4>
              World {w}: {PHASES[w - 1]?.name ?? ''}
            </h4>
          )}
          <ul>
            {chips
              .filter((c) => worldOf.get(c.puzzle) === w)
              .map((c) => {
                const gates = puzzleProgress(progress, c.puzzle).bestGates;
                const from = [...new Set(c.def.parts.map((p) => p.type))].filter(
                  (t) => t === 'NAND' || t in progress.chips,
                );
                return (
                  <li key={c.name}>
                    <span className="chip-name">{c.name}</span>
                    {gates !== null && <span className="note"> · {gates} NAND</span>}
                    {from.length > 0 && (
                      <span className="note"> · made from {from.join(', ')}</span>
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Under "Boss cleared" when the boss is the last of its world: the world's chips join the die. */
export function WorldClear({ world }: { world: number }) {
  const name = PHASES[world - 1]?.name ?? '';
  return (
    <div className="world-clear">
      <h3>
        World {world} cleared: {name}
      </h3>
      <p>These chips of yours are now part of your CPU:</p>
      <ChipTree world={world} />
    </div>
  );
}
