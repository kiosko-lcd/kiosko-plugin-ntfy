/**
 * The recent messages of one source profile, in memory: newest first, at
 * most `max`. ntfy's updates (a message with the `sequence_id` of an
 * earlier one replaces it), deletions (`message_delete`) and "read"
 * (`message_clear`) are applied here, and messages past their `expires`
 * leave. The last event id is kept to resume the stream from it.
 */
import type { Message } from './types.ts';

/** What a provider tells the store. */
export type StoreEvent =
  | { kind: 'message'; message: Message }
  | { kind: 'delete'; id: string; key: string; topic: string }
  | { kind: 'clear'; id: string; key: string; topic: string };

export class MessageStore {
  messages: Message[] = [];
  /** The id of the last event applied (a message, a deletion, a "read"): ntfy's `since`. */
  lastId: string | undefined;
  max: number;
  constructor(max = 50) {
    this.max = max;
  }

  /** Puts back what the cache had (after a restart). */
  restore(messages: readonly Message[], lastId?: string): void {
    this.messages = [...messages].sort((a, b) => b.time - a.time).slice(0, this.max);
    this.lastId = lastId;
  }

  /** Applies an event; true when the messages changed. */
  apply(e: StoreEvent): boolean {
    const before = this.messages;
    if (e.kind === 'message') {
      const m = e.message;
      this.lastId = m.id;
      // Seen already (a reconnect that asked a little too far back): nothing new.
      const same = before.find((x) => x.id === m.id);
      if (same) return false;
      const rest = before.filter((x) => !(x.key === m.key && x.topic === m.topic));
      // Newest first; a message as old as others goes before them (it came later).
      const at = rest.findIndex((x) => x.time <= m.time);
      rest.splice(at < 0 ? rest.length : at, 0, m);
      this.messages = rest.slice(0, this.max);
      return true;
    }
    this.lastId = e.id;
    if (e.kind === 'delete') {
      this.messages = before.filter((x) => !(x.topic === e.topic && (x.key === e.key || x.id === e.key)));
      return this.messages.length !== before.length;
    }
    let changed = false;
    this.messages = before.map((x) => {
      if (x.topic !== e.topic || (x.key !== e.key && x.id !== e.key) || x.read) return x;
      changed = true;
      return { ...x, read: true };
    });
    return changed;
  }

  /** Drops what expired; true when something did. */
  prune(now: number): boolean {
    const n = this.messages.length;
    this.messages = this.messages.filter((m) => !m.expires || m.expires > now);
    return this.messages.length !== n;
  }
}
