/**
 * The one header of every screen outside the workbench: the way
 * back on the left, the title, the screen's own actions, then the points and the theme. Same
 * order and place on every screen, so the player never hunts for "back".
 */
import type { ReactNode } from 'react';
import { ThemeSwitch } from '../theme/ThemeSwitch.tsx';
import { Balance } from './Balance.tsx';
import { useGame, type Screen } from './store.ts';

export function ScreenHeader({
  title,
  back = { label: 'Map', to: { kind: 'map' } },
  children,
  className = '',
}: {
  title: ReactNode;
  back?: { label: string; to: Screen };
  children?: ReactNode;
  className?: string;
}) {
  const open = useGame((s) => s.open);
  return (
    <header className={`map-head screen-head ${className}`.trim()}>
      <button onClick={() => open(back.to)} title={`Back to ${back.label}`}>
        ← {back.label}
      </button>
      <h1>{title}</h1>
      {children && <div className="map-actions">{children}</div>}
      <Balance />
      <ThemeSwitch />
    </header>
  );
}
