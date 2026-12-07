/** Storage entry point. The app gets its storage here and never touches IndexedDB itself. */
import { deleteProfileDb, DexieStorage } from './dexie.ts';
import { MemoryStorage } from './memory.ts';
import type { GameStorage } from './types.ts';

export type { GameStorage } from './types.ts';
export { MemoryStorage } from './memory.ts';
export * from './saveFile.ts';

/** IndexedDB storage if the browser has it, else memory (progress is then lost on reload). */
export function openStorage(profile = 'default'): { storage: GameStorage; persistent: boolean } {
  if (typeof indexedDB === 'undefined') return { storage: new MemoryStorage(), persistent: false };
  return { storage: new DexieStorage(profile), persistent: true };
}

/** Deletes all data of one profile on this device. */
export function deleteProfile(profile: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  return deleteProfileDb(profile);
}

/** Packs a save file into a short text for a link (deflate, then base64url). */
export async function packSave(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The opposite of packSave. Throws on text that is not a packed save. */
export async function unpackSave(packed: string): Promise<string> {
  const b64 = packed.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}
