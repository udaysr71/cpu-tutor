/**
 * Auto-backup to a folder: on browsers with the
 * File System Access API (desktop Chrome and Edge), the player picks a folder once; the game then
 * writes the save file there after each finished level and on "Back up now". A folder that a
 * cloud drive syncs gives a copy on other devices too. The folder handle is kept by the storage
 * module (meta "backupDir").
 */
import { markCopied } from './profiles.ts';
import { useGame } from './store.ts';

interface DirHandle {
  name: string;
  getFileHandle(
    name: string,
    o: { create: boolean },
  ): Promise<{
    createWritable(): Promise<{ write(d: string): Promise<void>; close(): Promise<void> }>;
  }>;
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
}

const KEY = 'backupDir';

export const backupSupported = () =>
  typeof window !== 'undefined' && 'showDirectoryPicker' in window;

export async function backupFolder(): Promise<DirHandle | null> {
  return ((await useGame.getState().getMeta(KEY)) as DirHandle | undefined) ?? null;
}

/** Asks for a folder (needs a click). */
export async function chooseBackupFolder(): Promise<string | null> {
  const pick = (window as unknown as { showDirectoryPicker: (o: object) => Promise<DirHandle> })
    .showDirectoryPicker;
  const dir = await pick({ mode: 'readwrite', id: 'cpu-tutor-backup' });
  await useGame.getState().setMeta(KEY, dir);
  return dir.name;
}

const fileName = () => `cpu-tutor-${useGame.getState().profile}.json`;

/**
 * Writes the save file into the folder. With `ask`, it may ask the browser for permission (only
 * from a click). Returns a note for the player.
 */
export async function backupNow(ask: boolean): Promise<string> {
  const dir = await backupFolder();
  if (!dir) return 'Choose a backup folder first.';
  let perm = (await dir.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
  if (perm !== 'granted' && ask)
    perm = (await dir.requestPermission?.({ mode: 'readwrite' })) ?? 'denied';
  if (perm !== 'granted') return 'The backup needs your permission. Press "Back up now".';
  const file = await dir.getFileHandle(fileName(), { create: true });
  const w = await file.createWritable();
  await w.write(useGame.getState().exportSave());
  await w.close();
  markCopied(useGame.getState().profile);
  return `Saved ${fileName()} in the folder ${dir.name}.`;
}
