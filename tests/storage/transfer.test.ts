import { describe, expect, it } from 'vitest';
import { MemoryStorage, packSave, unpackSave } from '../../src/storage/index.ts';

describe('transfer links and device settings', () => {
  it('packs a save into a URL-safe text and back, byte for byte', async () => {
    const text = JSON.stringify({
      format: 'x',
      events: Array.from({ length: 200 }, (_, i) => ({ seq: i + 1 })),
    });
    const packed = await packSave(text);
    expect(packed).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(packed.length).toBeLessThan(text.length);
    expect(await unpackSave(packed)).toBe(text);
    await expect(unpackSave('not-a-save')).rejects.toThrow();
  });

  it('keeps device settings apart from the event log', async () => {
    const s = new MemoryStorage();
    await s.setMeta('backupDir', { name: 'Backups' });
    expect(await s.getMeta('backupDir')).toEqual({ name: 'Backups' });
    expect(await s.load()).toEqual([]);
  });
});
