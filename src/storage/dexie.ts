/**
 * The IndexedDB storage, through Dexie. One database per profile. Tables: the event log, canvas
 * drafts (schema version 2) and device settings such as the backup folder (version 3). Dexie upgrades an old database in place; the event
 * table does not change.
 */
import { Dexie, type EntityTable } from 'dexie';
import type { EventPayload, GameEvent } from '../core/events.ts';
import type { GameStorage } from './types.ts';

class GameDb extends Dexie {
  events!: EntityTable<GameEvent, 'seq'>;
  drafts!: EntityTable<{ key: string; text: string }, 'key'>;
  meta!: EntityTable<{ key: string; value: unknown }, 'key'>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ events: '&seq' });
    this.version(2).stores({ events: '&seq', drafts: '&key' });
    this.version(3).stores({ events: '&seq', drafts: '&key', meta: '&key' });
  }
}

export class DexieStorage implements GameStorage {
  private readonly db: GameDb;

  constructor(profile = 'default') {
    this.db = new GameDb(`cpu-tutor-${profile}`);
  }

  load(): Promise<GameEvent[]> {
    return this.db.events.orderBy('seq').toArray();
  }

  append(payload: EventPayload, at: string): Promise<GameEvent> {
    return this.db.transaction('rw', this.db.events, async () => {
      const last = await this.db.events.orderBy('seq').last();
      const event: GameEvent = { ...payload, seq: (last?.seq ?? 0) + 1, at };
      await this.db.events.add(event);
      return event;
    });
  }

  async loadDrafts(): Promise<Record<string, string>> {
    const rows = await this.db.drafts.toArray();
    return Object.fromEntries(rows.map((r) => [r.key, r.text]));
  }

  async saveDraft(key: string, text: string | null): Promise<void> {
    if (text === null) await this.db.drafts.delete(key);
    else await this.db.drafts.put({ key, text });
  }

  async clearDrafts(): Promise<void> {
    await this.db.drafts.clear();
  }

  async getMeta(key: string): Promise<unknown> {
    return (await this.db.meta.get(key))?.value;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.db.meta.put({ key, value });
  }

  replaceAll(events: readonly GameEvent[]): Promise<void> {
    return this.db.transaction('rw', this.db.events, async () => {
      await this.db.events.clear();
      await this.db.events.bulkAdd([...events]);
    });
  }
}

/** Deletes the database of one profile. */
export function deleteProfileDb(profile: string): Promise<void> {
  return Dexie.delete(`cpu-tutor-${profile}`);
}
