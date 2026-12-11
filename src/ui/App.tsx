import { useCallback, useEffect, useState } from 'react';
import { AchievementsScreen } from './game/AchievementsScreen.tsx';
import { DailyScreen } from './game/DailyScreen.tsx';
import { AchievementToast } from './game/AchievementToast.tsx';
import { CodexScreen } from './game/CodexScreen.tsx';
import { MapScreen } from './game/MapScreen.tsx';
import { LevelScreen } from './game/LevelScreen.tsx';
import { SettingsScreen } from './game/SettingsScreen.tsx';
import { PartsScreen } from './game/PartsScreen.tsx';
import { HelpScreen } from './game/HelpScreen.tsx';
import { PosterScreen } from './game/PosterScreen.tsx';
import { netlistDoc } from './workbench/startDoc.ts';
import { chipLibrary } from '../core/chips.ts';
import { Balance } from './game/Balance.tsx';
import { ThemeSwitch } from './theme/ThemeSwitch.tsx';
import type { Netlist } from '../engine/index.ts';
import { TransferPrompt } from './game/TransferPrompt.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { setErrorContext } from './errorLog.ts';
import { PuzzleScreen } from './game/PuzzleScreen.tsx';
import { ReviewScreen } from './game/ReviewScreen.tsx';
import { StatsScreen } from './game/StatsScreen.tsx';
import { TitleScreen } from './game/TitleScreen.tsx';
import { useGame } from './game/store.ts';
import './game/game.css';
import { EMPTY_DOC } from './workbench/doc.ts';
import { useWorkbench } from './workbench/store.ts';
import { Workbench } from './workbench/Workbench.tsx';

function Sandbox({ netlist }: { netlist?: Netlist | undefined }) {
  const open = useGame((s) => s.open);
  useEffect(() => {
    // A chip from the parts bin or a chip file opens with its pins and parts; chips it uses come
    // from its own library.
    const doc = netlist
      ? netlistDoc(netlist, { inputs: netlist.inputs, outputs: netlist.outputs })
      : EMPTY_DOC;
    // Every chip in the parts bin can be placed, plus the chips a
    // chip file brings with it.
    const { progress } = useGame.getState();
    const library = { ...(netlist?.chips ?? {}), ...chipLibrary(progress.chips) };
    const mine = Object.values(progress.chips).map((c) => ({
      name: c.name,
      inputs: c.inputs,
      outputs: c.outputs,
    }));
    const extra = Object.entries(netlist?.chips ?? {})
      .filter(([name]) => !progress.chips[name])
      .map(([name, d]) => ({ name, inputs: d.inputs, outputs: d.outputs }));
    useWorkbench.getState().setup({
      doc,
      spec: null,
      allowed: null,
      chips: [...mine, ...extra].sort((a, b) => (a.name < b.name ? -1 : 1)),
      library,
      netlists: {},
    });
  }, [netlist]);
  return (
    <main className="puzzle">
      <header className="brief">
        {/* Back goes to the screen that opened the sandbox. */}
        {netlist ? (
          <button onClick={() => open({ kind: 'parts' })}>← Parts bin</button>
        ) : (
          <button onClick={() => open({ kind: 'map' })}>← Map</button>
        )}
        <div className="brief-text">
          <h1>Sandbox</h1>
          <p>
            Build any circuit with the parts and the chips you built. Type the expected outputs to
            test it.
          </p>
        </div>
        <Balance />
        <ThemeSwitch />
      </header>
      <Workbench />
    </main>
  );
}

const sectionProp = (section: string | undefined) => (section === undefined ? {} : { section });

/**
 * An always-present live region for achievements: a region that is mounted together with its
 * text is often not announced (WCAG 4.1.3).
 */
function AchievementAnnouncer() {
  const id = useGame((s) => s.toasts[0]);
  const bundle = useGame((s) => s.bundle);
  const a = bundle?.achievements.find((x) => x.id === id);
  return (
    <p className="sr-only" aria-live="polite">
      {a ? `Achievement: ${a.name}. ${a.text}` : ''}
    </p>
  );
}

export function App() {
  const body = <Screen />;
  return (
    <>
      {body}
      <AchievementToast />
      <AchievementAnnouncer />
    </>
  );
}

function Screen() {
  const status = useGame((s) => s.status);
  const error = useGame((s) => s.error);
  // The title screen shows once per page load, before the map.
  const [started, setStarted] = useState(false);
  const start = useCallback(() => setStarted(true), []);
  useEffect(() => {
    void useGame.getState().init();
    // Dev builds only: let a script check the game state (export/import round trip).
    if (import.meta.env.DEV) Object.assign(window, { __game: useGame });
  }, []);
  if (status === 'loading') return <p className="note">Loading…</p>;
  if (status === 'error') return <p className="warn-box">{error}</p>;
  if (!started) return <TitleScreen onStart={start} />;
  return (
    <>
      <TransferPrompt />
      <ErrorBoundary onBack={() => useGame.getState().open({ kind: 'map' })}>
        <ScreenBody />
      </ErrorBoundary>
    </>
  );
}

/**
 * On each screen change: name the page after the screen's heading and move focus to it, so a
 * screen reader says where the player is and Tab starts at the top of the new screen
 * (WCAG 2.4.2, 2.4.3).
 */
function useScreenFocus(key: string) {
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const h1 = document.querySelector<HTMLElement>('main h1, h1');
      const name = h1?.textContent?.trim();
      document.title = name ? `${name} · CPU Tutor` : 'CPU Tutor';
      if (!h1) return;
      if (!h1.hasAttribute('tabindex')) h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [key]);
}

function ScreenBody() {
  const screen = useGame((s) => s.screen);
  setErrorContext(screen.kind === 'puzzle' ? `puzzle ${screen.id}` : screen.kind);
  useScreenFocus(JSON.stringify(screen));
  if (screen.kind === 'puzzle') {
    const key = `${screen.id}#${screen.section ?? ''}`;
    return <PuzzleScreen key={key} id={screen.id} {...sectionProp(screen.section)} />;
  }
  if (screen.kind === 'sandbox') return <Sandbox netlist={screen.netlist} />;
  if (screen.kind === 'stats') return <StatsScreen />;
  if (screen.kind === 'review') return <ReviewScreen />;
  if (screen.kind === 'codex') return <CodexScreen />;
  if (screen.kind === 'achievements') return <AchievementsScreen />;
  if (screen.kind === 'daily') return <DailyScreen />;
  if (screen.kind === 'level') return <LevelScreen level={screen.level} />;
  if (screen.kind === 'settings') return <SettingsScreen />;
  if (screen.kind === 'parts') return <PartsScreen />;
  if (screen.kind === 'help') return <HelpScreen />;
  if (screen.kind === 'poster') return <PosterScreen />;
  return <MapScreen />;
}
