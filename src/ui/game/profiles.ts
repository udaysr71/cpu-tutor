/**
 * Local profiles: several named players on one device, each with
 * its own database. The list and the current name live in localStorage; progress stays in
 * the storage module.
 */
const LIST = 'cpu-tutor.profiles';
const CURRENT = 'cpu-tutor.profile';

const read = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    // Storage is off: profiles last for this visit only.
  }
};

export function listProfiles(): string[] {
  try {
    const v = JSON.parse(read(LIST) ?? '[]') as unknown;
    const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    return list.includes('default') ? list : ['default', ...list];
  } catch {
    return ['default'];
  }
}

export function currentProfile(): string {
  const p = read(CURRENT);
  return p && listProfiles().includes(p) ? p : 'default';
}

/** A profile name: letters, digits, spaces and dashes, 1 to 24 characters. */
export const validProfileName = (name: string) => /^[A-Za-z0-9 -]{1,24}$/.test(name.trim());

export function addProfile(name: string): void {
  const list = listProfiles();
  if (!list.includes(name)) write(LIST, JSON.stringify([...list, name]));
}

export function removeProfile(name: string): void {
  write(LIST, JSON.stringify(listProfiles().filter((p) => p !== name)));
  if (currentProfile() === name) write(CURRENT, 'default');
}

export function setCurrentProfile(name: string): void {
  write(CURRENT, name);
}

/** The name shown for a profile ("default" shows as "Player 1"). */
export const profileLabel = (p: string) => (p === 'default' ? 'Player 1' : p);

const COPY = 'cpu-tutor.lastCopy.';

/** When the player last kept a copy of this profile (export, backup or transfer link). */
export function lastCopy(profile: string): string | null {
  return read(COPY + profile);
}

export function markCopied(profile: string): void {
  write(COPY + profile, new Date().toISOString());
}
