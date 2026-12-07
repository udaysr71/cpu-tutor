/** A storage that keeps the log in memory: for tests, and when IndexedDB is not available. */
import type { EventPayload, GameEvent } from '../core/events.ts';
import type { GameStorage } from './types.ts';

export class MemoryStorage implements GameStorage {
  private events: GameEvent[] = [];
  private drafts = new Map<string, string>();
  private meta = new Map<string, unknown>();

  load(): Promise<GameEvent[]> {
    return Promise.resolve(structuredClone(this.events));
  }

  append(payload: EventPayload, at: string): Promise<GameEvent> {
    const event: GameEvent = { ...structuredClone(payload), seq: this.events.length + 1, at };
    this.events.push(event);
    return Promise.resolve(structuredClone(event));
  }

  replaceAll(events: readonly GameEvent[]): Promise<void> {
    this.events = structuredClone([...events]);
    return Promise.resolve();
  }

  loadDrafts(): Promise<Record<string, string>> {
    return Promise.resolve(Object.fromEntries(this.drafts));
  }

  saveDraft(key: string, text: string | null): Promise<void> {
    if (text === null) this.drafts.delete(key);
    else this.drafts.set(key, text);
    return Promise.resolve();
  }

  clearDrafts(): Promise<void> {
    this.drafts.clear();
    return Promise.resolve();
  }

  getMeta(key: string): Promise<unknown> {
    return Promise.resolve(this.meta.get(key));
  }

  setMeta(key: string, value: unknown): Promise<void> {
    this.meta.set(key, value);
    return Promise.resolve();
  }
}
