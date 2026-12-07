/**
 * Achievements: every achievement of the content, earned or not. A secret one
 * ("glorious failure") shows only its name slot until it is earned. Derived from the event log.
 * Two lists of rows with dividers, not a grid of cards.
 */
import type { ReactNode } from 'react';
import { ScreenHeader } from './ScreenHeader.tsx';
import { useGame } from './store.ts';

export function AchievementsScreen() {
  const bundle = useGame((s) => s.bundle)!;
  const earned = useGame((s) => s.achievements);
  const got = new Set(earned.map((a) => a.id));
  const all = bundle.achievements;
  const has = all.filter((a) => got.has(a.id));
  const rest = all.filter((a) => !got.has(a.id));
  const row = (a: (typeof all)[number], earnedNow: boolean): ReactNode => {
    const hidden = a.secret === true && !earnedNow;
    return (
      <li key={a.id} className={`achievement ${earnedNow ? 'earned' : 'locked'}`}>
        <span className="achievement-mark" aria-hidden="true">
          {earnedNow ? '★' : hidden ? '?' : '☆'}
        </span>
        <div>
          <strong>{hidden ? 'Secret achievement' : a.name}</strong>
          <p>
            {hidden ? 'Some mistakes are worth a badge. Find this one by a wrong run.' : a.text}
          </p>
        </div>
      </li>
    );
  };
  return (
    <main className="map achievements-screen">
      <ScreenHeader title="Achievements" />
      <p className="note">
        {earned.length} of {all.length} earned.
      </p>
      {has.length > 0 && (
        <section>
          <h2>Earned</h2>
          <ul className="achievement-list">{has.map((a) => row(a, true))}</ul>
        </section>
      )}
      {rest.length > 0 && (
        <section>
          <h2>Not earned yet</h2>
          <ul className="achievement-list">{rest.map((a) => row(a, false))}</ul>
        </section>
      )}
    </main>
  );
}
