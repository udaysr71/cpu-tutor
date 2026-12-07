/**
 * Save tools in Settings: local profiles, the backup folder, and a
 * transfer link that carries the whole save after "#" (it never reaches a server).
 */
import { useEffect, useState } from 'react';
import { packSave } from '../../storage/index.ts';
import { backupFolder, backupNow, backupSupported, chooseBackupFolder } from './backup.ts';
import {
  addProfile,
  lastCopy,
  listProfiles,
  markCopied,
  profileLabel,
  validProfileName,
} from './profiles.ts';
import { useGame } from './store.ts';

export function Profiles() {
  const profile = useGame((s) => s.profile);
  const [list, setList] = useState(listProfiles);
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  return (
    <section aria-label="Profiles">
      <h2>Profiles</h2>
      <p className="note">Each profile has its own progress on this device.</p>
      <ul className="profiles">
        {list.map((p) => (
          <li key={p}>
            {profileLabel(p)}
            {p === profile ? (
              ' (playing now)'
            ) : (
              <>
                {' '}
                <button onClick={() => void useGame.getState().switchProfile(p)}>
                  Play as {profileLabel(p)}
                </button>{' '}
                <button
                  className="danger"
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Delete ${profileLabel(p)} and all its progress on this device?`,
                      )
                    )
                      return;
                    void useGame
                      .getState()
                      .deleteProfile(p)
                      .then(() => setList(listProfiles()));
                  }}
                >
                  Delete
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (!validProfileName(n)) {
            setNote('Use 1 to 24 letters, digits, spaces or dashes.');
            return;
          }
          addProfile(n);
          setList(listProfiles());
          setName('');
          setNote(null);
        }}
      >
        <label>
          New profile{' '}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="New profile name"
          />
        </label>
        <button type="submit">Add</button>
      </form>
      {note && <p className="bad">{note}</p>}
    </section>
  );
}

export function Backup() {
  const profile = useGame((s) => s.profile);
  const [folder, setFolder] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void backupFolder().then((d) => setFolder(d?.name ?? null));
  }, []);
  const copied = lastCopy(profile);
  const share = async () => {
    const packed = await packSave(useGame.getState().exportSave());
    const url = `${location.origin}${location.pathname}#save=${packed}`;
    await navigator.clipboard.writeText(url);
    markCopied(profile);
    setNote(
      `The transfer link is copied (${Math.round(url.length / 1024)} KB). Open it on the other device.`,
    );
  };
  return (
    <section aria-label="Backup">
      <h2>Backup and transfer</h2>
      <p className="note">
        {copied
          ? `Last copy: ${new Date(copied).toLocaleDateString()}.`
          : 'No copy of this profile yet.'}
      </p>
      {backupSupported() ? (
        <div className="row">
          <button
            onClick={() =>
              void chooseBackupFolder().then(
                (n) => {
                  setFolder(n);
                  return backupNow(true).then(setNote);
                },
                () => setNote('No folder was chosen.'),
              )
            }
          >
            {folder ? `Backup folder: ${folder}` : 'Choose a backup folder'}
          </button>
          {folder && (
            <button
              onClick={() => void backupNow(true).then(setNote, (e: Error) => setNote(e.message))}
            >
              Back up now
            </button>
          )}
        </div>
      ) : (
        <p className="note">This browser cannot write to a folder. Export a save file instead.</p>
      )}
      <p className="note">
        The game writes the backup after each finished level. A folder that a cloud drive syncs
        gives you a copy on your other devices.
      </p>
      <button onClick={() => void share().catch(() => setNote('The link could not be copied.'))}>
        Copy a transfer link
      </button>
      {note && <p className="note">{note}</p>}
    </section>
  );
}
