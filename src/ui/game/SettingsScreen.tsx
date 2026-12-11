/**
 * Settings: theme, wire palette, text size,
 * motion, run speed, review session length, and the save data tools. Display settings only:
 * none of them changes a result.
 */
import { useRef, useState } from 'react';
import { useSettings, type Settings } from '../theme/settings.ts';
import { useTheme } from '../theme/theme.ts';
import { download } from './download.ts';
import { useGame } from './store.ts';
import { ScreenHeader } from './ScreenHeader.tsx';
import { Backup, Profiles } from './SaveTools.tsx';
import { ErrorLogSection } from './ErrorLogSection.tsx';

function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; text: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      {options.map((o) => (
        <label key={String(o.value)}>
          <input
            type="radio"
            name={label}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
          />
          {o.text}
        </label>
      ))}
    </fieldset>
  );
}

export function SettingsScreen() {
  const { settings, update } = useSettings();
  const { theme, setTheme } = useTheme();
  const fileInput = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState<string | null>(null);
  const set =
    <K extends keyof Settings>(k: K) =>
    (v: Settings[K]) =>
      update({ [k]: v });
  return (
    <main className="map settings-screen">
      <ScreenHeader title="Settings" />
      <section aria-label="Display">
        <h2>Display</h2>
        <Choice
          label="Theme"
          value={theme}
          options={[
            { value: 'dark', text: 'Dark' },
            { value: 'light', text: 'Light' },
          ]}
          onChange={setTheme}
        />
        <Choice
          label="Wire colours"
          value={settings.palette}
          options={[
            { value: 'standard', text: 'Standard' },
            { value: 'colorblind', text: 'Colour-blind safe (blue and orange)' },
          ]}
          onChange={set('palette')}
        />
        <Choice
          label="Text size"
          value={settings.textSize}
          options={[
            { value: 100, text: 'Normal' },
            { value: 115, text: 'Large' },
            { value: 130, text: 'Larger' },
          ]}
          onChange={set('textSize')}
        />
        <Choice
          label="Motion"
          value={settings.motion}
          options={[
            { value: 'system', text: 'As the system says' },
            { value: 'reduce', text: 'Less motion' },
          ]}
          onChange={set('motion')}
        />
      </section>
      <section aria-label="Play">
        <h2>Play</h2>
        <Choice
          label="Run speed of programs"
          value={settings.runSpeed}
          options={[
            { value: 2, text: '2 per second' },
            { value: 10, text: '10 per second' },
            { value: 100, text: '100 per second' },
            { value: 0, text: 'Full' },
          ]}
          onChange={set('runSpeed')}
        />
        <Choice
          label="Review session"
          value={settings.session}
          options={[
            { value: 5, text: '5 minutes' },
            { value: 10, text: '10 minutes' },
            { value: 20, text: '20 minutes' },
          ]}
          onChange={set('session')}
        />
        <Choice
          label="Single-key shortcuts in the circuit editor"
          value={settings.singleKeys ? 'on' : 'off'}
          options={[
            { value: 'on', text: 'Everywhere on the puzzle screen' },
            { value: 'off', text: 'Only when the canvas has focus (for speech input)' },
          ]}
          onChange={(v) => update({ singleKeys: v === 'on' })}
        />
      </section>
      <Profiles />
      <Backup />
      <section aria-label="Data">
        <h2>Data</h2>
        <p className="note">Your progress stays on this device. Export it to keep a copy.</p>
        <div className="row">
          <button onClick={() => download('cpu-tutor-save.json', useGame.getState().exportSave())}>
            Export save
          </button>
          <button onClick={() => fileInput.current?.click()}>Import save</button>
          <button
            className="danger"
            onClick={() => {
              if (
                window.confirm(
                  'Delete all progress on this device and start a new game? Export a save first if you want to keep it.',
                )
              )
                void useGame.getState().resetAll();
            }}
          >
            Delete progress
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            if (!window.confirm('Replace all progress on this device with this save file?')) return;
            void f
              .text()
              .then((t) => useGame.getState().importSave(t))
              .then(
                () => setNote('Progress imported.'),
                (err: Error) => setNote(`The save was not imported: ${err.message}`),
              );
          }}
        />
        {note && <p className="note">{note}</p>}
      </section>
      <ErrorLogSection />
    </main>
  );
}
