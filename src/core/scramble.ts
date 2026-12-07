/**
 * Locked solution files.
 * A solution is stored scrambled and decoded only after the player unlocks it.
 * This is a speed bump, not security: anyone who reads the code can decode it.
 *
 * Method: UTF-8 bytes XOR a mulberry32 keystream seeded by hash(key), then base64.
 * The key is the puzzle (or section) id plus the content salt. Deterministic: the same
 * text and key always give the same output, so builds are reproducible.
 */
import { createRng, hashString } from './rng.ts';

function keystream(key: string, length: number): Uint8Array {
  const rng = createRng(hashString(key));
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 4) {
    const word = rng.nextU32();
    for (let j = 0; j < 4 && i + j < length; j++) out[i + j] = (word >>> (8 * j)) & 0xff;
  }
  return out;
}

function xorBytes(bytes: Uint8Array, key: string): Uint8Array {
  const ks = keystream(key, bytes.length);
  return bytes.map((b, i) => b ^ ks[i]!);
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64(text: string): Uint8Array {
  const bin = atob(text);
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

export function solutionKey(id: string, salt: string): string {
  return `${id}:${salt}`;
}

export function scramble(text: string, key: string): string {
  return toBase64(xorBytes(new TextEncoder().encode(text), key));
}

export function unscramble(data: string, key: string): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(xorBytes(fromBase64(data), key));
}
