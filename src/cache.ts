/**
 * The last few messages, kept in the plugin's RAM cache folder (`ctx.cacheDir`,
 * a tmpfs) so a restart of Kiosko doesn't blank the widgets, and the stream
 * resumes from the last id. Never in `dataDir`: the panel runs day and night
 * and a message can come every minute; the SSD shouldn't pay for that. After
 * a reboot the folder is empty and the first connection asks the server for
 * the last hours instead (`sinceMs`).
 *
 * Writes are put together: one at most every `delayMs`, the latest state.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Message } from './types.ts';

/** How many messages survive a restart. */
export const SAVED = 20;

interface Saved {
  v: 1;
  /** Which server and topics they are from: another one starts afresh. */
  sig: string;
  lastId?: string;
  messages: Message[];
}

const safe = (s: string) => s.replace(/[^\w.-]+/g, '_').slice(0, 64);

export const cacheFileOf = (dir: string, profile?: string): string => join(dir, profile ? `messages-${safe(profile)}.json` : 'messages.json');

/**
 * The writes in flight, by file, across every instance: a source that
 * restarts (its options changed, Kiosko reloads the plugin) makes a new
 * cache for the same file while the old one may still be writing. Writes to
 * one file go one after another, and a `load` waits for them.
 */
const inFlight = new Map<string, Promise<void>>();
let tmpCount = 0;

export class MessageCache {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending: (() => { messages: Message[]; lastId?: string }) | undefined;
  readonly file: string;
  private readonly dir: string;
  private readonly sig: string;
  private readonly delayMs: number;
  constructor(dir: string, sig: string, profile?: string, delayMs = 2000) {
    this.dir = dir;
    this.sig = sig;
    this.delayMs = delayMs;
    this.file = cacheFileOf(dir, profile);
  }

  async load(): Promise<{ messages: Message[]; lastId?: string } | null> {
    await inFlight.get(this.file);
    try {
      const s = JSON.parse(await readFile(this.file, 'utf8')) as Saved;
      if (s?.v !== 1 || s.sig !== this.sig || !Array.isArray(s.messages)) return null;
      return { messages: s.messages, ...(s.lastId ? { lastId: s.lastId } : {}) };
    } catch {
      return null;
    }
  }

  /** Saves `state()` within `delayMs`, once however many changes come meanwhile. */
  schedule(state: () => { messages: Message[]; lastId?: string }): void {
    this.pending = state;
    if (this.timer) return;
    this.timer = setTimeout(() => void this.flush(), this.delayMs);
    this.timer.unref?.();
  }

  /**
   * Writes what is pending now (the source stops), after any write to the
   * same file still in flight. Resolves once it is on disk (or failed: the
   * messages are then kept in memory only); never rejects.
   */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const before = inFlight.get(this.file) ?? Promise.resolve();
    const state = this.pending;
    this.pending = undefined;
    if (!state) return before;
    const { messages, lastId } = state();
    const body: Saved = { v: 1, sig: this.sig, ...(lastId ? { lastId } : {}), messages: messages.slice(0, SAVED) };
    // A temporary file of its own: two writers never share one.
    const tmp = `${this.file}.${process.pid}.${++tmpCount}.tmp`;
    const write = before.then(async () => {
      try {
        await mkdir(this.dir, { recursive: true });
        await writeFile(tmp, JSON.stringify(body));
        await rename(tmp, this.file);
      } catch {
        await rm(tmp, { force: true }).catch(() => {});
      }
    });
    inFlight.set(this.file, write);
    void write.then(() => {
      if (inFlight.get(this.file) === write) inFlight.delete(this.file);
    });
    return write;
  }
}
