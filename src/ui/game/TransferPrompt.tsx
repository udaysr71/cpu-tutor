/** Opens a transfer link (#save=…): asks once, then replaces this profile's progress with it. */
import { useState } from 'react';
import { unpackSave } from '../../storage/index.ts';
import { profileLabel } from './profiles.ts';
import { useGame } from './store.ts';

const packedFromHash = () =>
  typeof location !== 'undefined' && location.hash.startsWith('#save=')
    ? location.hash.slice('#save='.length)
    : null;

const clearHash = () => history.replaceState(null, '', location.pathname + location.search);

export function TransferPrompt() {
  const profile = useGame((s) => s.profile);
  const [packed, setPacked] = useState(packedFromHash);
  const [error, setError] = useState<string | null>(null);
  if (!packed) return null;
  const load = async () => {
    try {
      await useGame.getState().importSave(await unpackSave(packed));
      clearHash();
      setPacked(null);
    } catch (e) {
      setError(`This link holds no valid save: ${(e as Error).message}`);
    }
  };
  return (
    <div className="warn-box transfer" role="dialog" aria-label="Transfer link">
      <p>
        This link holds a saved game. Load it? It replaces the progress of {profileLabel(profile)}{' '}
        on this device.
      </p>
      <button className="primary" onClick={() => void load()}>
        Load the saved game
      </button>{' '}
      <button
        onClick={() => {
          clearHash();
          setPacked(null);
        }}
      >
        Ignore
      </button>
      {error && <p className="bad">{error}</p>}
    </div>
  );
}
