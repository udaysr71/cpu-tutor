/**
 * The one storage interface (CLAUDE.md: no other module touches IndexedDB). It stores the
 * append-only event log, from which all progress is derived, and canvas drafts: scratch work that
 * no result depends on and that the save file does not carry.
 */
import type { EventPayload, GameEvent } from '../core/events.ts';

export interface GameStorage {
  /** All events, in seq order. */
  load(): Promise<GameEvent[]>;
  /** Appends one event with the next seq number. `at` is the time to store (ISO 8601). */
  append(payload: EventPayload, at: string): Promise<GameEvent>;
  /** Replaces the whole log, for import. */
  replaceAll(events: readonly GameEvent[]): Promise<void>;
  /** All canvas drafts, by key (a puzzle unit). */
  loadDrafts(): Promise<Record<string, string>>;
  /** Stores a draft; null deletes it. */
  saveDraft(key: string, text: string | null): Promise<void>;
  /** Deletes every draft (a new game). */
  clearDrafts(): Promise<void>;
  /** Device settings of this profile that are not progress, such as the backup folder handle. */
  getMeta(key: string): Promise<unknown>;
  setMeta(key: string, value: unknown): Promise<void>;
}
