/**
 * ntfy (https://ntfy.sh, or your own server): one long-lived HTTP request
 * to `/<topic1>,<topic2>/json` that sends a JSON object per line (the
 * subscribe API's NDJSON stream), with `since=<last id>` so nothing sent
 * while it was away is lost. It is opened again after a pause that doubles
 * up to a minute, and dropped and opened again when nothing (not even
 * ntfy's keepalive, every 45 s) comes for two and a half minutes. When the
 * stream never gets going (a proxy that holds the body back), `auto` falls
 * back to polling (`?poll=1`) and tries streaming again now and then.
 */
import type { StoreEvent } from '../store.ts';
import { cleanText, plainMarkdown } from '../text.ts';
import type { Attachment, Message, Priority } from '../types.ts';
import {
  AuthError,
  baseUrl,
  defaultBackoff,
  defaultSleep,
  shortError,
  type ConnDeps,
  type NotifyProvider,
  type ProviderOptions,
  type Sink,
} from './provider.ts';

/** ntfy's topic names: letters, digits, `_` and `-`, up to 64. */
export const TOPIC_RE = /^[-_A-Za-z0-9]{1,64}$/;

export const validTopics = (topics: readonly string[]): string[] => [...new Set(topics.map((t) => t.trim()).filter((t) => TOPIC_RE.test(t)))];

/** One event of the stream, as the plugin reads it. */
export type NtfyEvent = { kind: 'open' } | { kind: 'keepalive' } | { kind: 'other'; event: string } | StoreEvent;

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

function priorityOf(v: unknown): Priority {
  const n = num(v);
  return n !== undefined && n >= 1 && n <= 5 ? (Math.round(n) as Priority) : 3;
}

function attachmentOf(v: unknown): Attachment | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const a = v as Record<string, unknown>;
  const name = str(a.name) ?? str(a.url)?.split('/').pop() ?? 'file';
  const out: Attachment = { name };
  const type = str(a.type), size = num(a.size), url = str(a.url), expires = num(a.expires);
  if (type) out.type = type;
  if (size !== undefined) out.size = size;
  if (url) out.url = url;
  if (expires) out.expires = expires * 1000;
  return out;
}

/**
 * A line of the stream (already parsed) as an event: `open`, `keepalive`,
 * a `message`, a `message_delete` or a `message_clear`; anything else
 * (`poll_request`, an event of a newer ntfy) is `other`. Null for what
 * isn't an ntfy event at all.
 */
export function ntfyEvent(raw: unknown): NtfyEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const event = str(o.event);
  const id = str(o.id);
  if (!event) return null;
  if (event === 'open') return { kind: 'open' };
  if (event === 'keepalive') return { kind: 'keepalive' };
  const topic = str(o.topic) ?? '';
  if ((event === 'message_delete' || event === 'message_clear') && id) {
    const key = str(o.sequence_id) ?? id;
    return { kind: event === 'message_delete' ? 'delete' : 'clear', id, key, topic };
  }
  if (event !== 'message' || !id) return { kind: 'other', event };
  const time = (num(o.time) ?? 0) * 1000;
  const md = o.content_type === 'text/markdown';
  const rawBody = typeof o.message === 'string' ? cleanText(o.message) : '';
  const body = md ? plainMarkdown(rawBody) : rawBody;
  const title = str(o.title) ? cleanText(o.title as string) : undefined;
  const tags = Array.isArray(o.tags) ? o.tags.filter((t): t is string => typeof t === 'string' && !!t.trim()).slice(0, 12) : [];
  const actions = Array.isArray(o.actions)
    ? o.actions.map((a) => (a && typeof a === 'object' ? str((a as Record<string, unknown>).label) : undefined)).filter((l): l is string => !!l).slice(0, 3)
    : [];
  const m: Message = { id, key: str(o.sequence_id) ?? id, time, topic, priority: priorityOf(o.priority), tags };
  if (title) m.title = title;
  if (body) m.body = body;
  const click = str(o.click);
  if (click) m.click = click;
  const att = attachmentOf(o.attachment);
  if (att) m.attachment = att;
  // A file with no words: ntfy writes "You received a file: cam.png" as its message; the attachment says it.
  if (att && m.body && /^You received a file: /.test(m.body)) delete m.body;
  if (actions.length) m.actions = actions;
  const expires = num(o.expires);
  if (expires) m.expires = expires * 1000;
  return { kind: 'message', message: m };
}

/**
 * Cuts a byte stream into lines. Bytes are decoded as UTF-8 across chunks
 * (a Chinese character split between two reads stays whole), and a line is
 * only given once its newline has come.
 */
export class LineSplitter {
  private rest = '';
  private decoder = new TextDecoder('utf-8');
  push(chunk: Uint8Array | string): string[] {
    this.rest += typeof chunk === 'string' ? chunk : this.decoder.decode(chunk, { stream: true });
    const parts = this.rest.split('\n');
    this.rest = parts.pop() ?? '';
    return parts.map((l) => l.replace(/\r$/, '')).filter((l) => l.trim());
  }
  /** What is left at the end (a last line without a newline). */
  end(): string[] {
    const last = (this.rest + this.decoder.decode()).trim();
    this.rest = '';
    return last ? [last] : [];
  }
}

/** Parses NDJSON lines into events, skipping lines that aren't JSON (a proxy's banner). */
export function parseLines(lines: readonly string[]): NtfyEvent[] {
  const out: NtfyEvent[] = [];
  for (const l of lines) {
    try {
      const e = ntfyEvent(JSON.parse(l));
      if (e) out.push(e);
    } catch {
      /* not JSON */
    }
  }
  return out;
}

/** The headers that log in, from a token or a user and password. */
export function authHeaders(o: Pick<ProviderOptions, 'token' | 'user' | 'password'>): Record<string, string> {
  if (o.token.trim()) return { authorization: `Bearer ${o.token.trim()}` };
  if (o.user.trim()) return { authorization: `Basic ${Buffer.from(`${o.user.trim()}:${o.password}`).toString('base64')}` };
  return {};
}

/** `https://ntfy.sh/alerts,backups/json?since=…` (`poll=1` for one answer and done). */
export function subscribeUrl(o: Pick<ProviderOptions, 'url' | 'topics' | 'sinceMs'>, lastId: string | undefined, poll: boolean): string {
  const topics = validTopics(o.topics).join(',');
  const q = new URLSearchParams();
  if (poll) q.set('poll', '1');
  if (lastId) q.set('since', lastId);
  else if (o.sinceMs > 0) q.set('since', `${Math.max(1, Math.round(o.sinceMs / 1000))}s`);
  else if (poll) q.set('since', 'latest');
  const qs = q.toString();
  return `${baseUrl(o.url)}/${topics}/json${qs ? `?${qs}` : ''}`;
}

async function failure(res: Response): Promise<Error> {
  let detail = '';
  try {
    const j = (await res.json()) as { error?: string };
    if (j?.error) detail = `: ${j.error}`;
  } catch {
    /* no JSON */
  }
  const msg = `HTTP ${res.status}${detail}`;
  return res.status === 401 || res.status === 403 ? new AuthError(msg) : new Error(msg);
}

function deliver(events: NtfyEvent[], sink: Sink, onOpen: () => void): void {
  for (const e of events) {
    if (e.kind === 'open') onOpen();
    else if (e.kind === 'message' || e.kind === 'delete' || e.kind === 'clear') sink.event(e);
  }
}

/**
 * One stream, until it ends or fails. Resolves when the server closed it
 * (after `opened` was called, if the server said so), rejects on an error.
 */
async function streamOnce(o: ProviderOptions, sink: Sink, deps: ConnDeps, opened: () => void): Promise<void> {
  const ac = new AbortController();
  const stop = () => ac.abort();
  deps.signal.addEventListener('abort', stop, { once: true });
  const idleMs = deps.idleMs ?? 150_000;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const arm = () => {
    clearTimeout(idle);
    idle = setTimeout(() => ((timedOut = true), ac.abort()), idleMs);
  };
  try {
    arm();
    const res = await deps.fetch(subscribeUrl(o, sink.lastId(), false), { headers: { ...authHeaders(o), 'user-agent': deps.agent, accept: 'application/x-ndjson' }, signal: ac.signal });
    if (!res.ok) throw await failure(res);
    if (!res.body) throw new Error('no body');
    const split = new LineSplitter();
    const reader = res.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      arm();
      deliver(parseLines(split.push(value)), sink, opened);
    }
    deliver(parseLines(split.end()), sink, opened);
  } catch (err) {
    if (timedOut) throw new Error('no keepalive');
    throw err;
  } finally {
    clearTimeout(idle);
    deps.signal.removeEventListener('abort', stop);
  }
}

/** One poll: what came since the last id. */
export async function pollOnce(o: ProviderOptions, sink: Sink, deps: Pick<ConnDeps, 'fetch' | 'agent'> & { signal?: AbortSignal }): Promise<void> {
  const res = await deps.fetch(subscribeUrl(o, sink.lastId(), true), { headers: { ...authHeaders(o), 'user-agent': deps.agent }, signal: deps.signal ?? AbortSignal.timeout(30_000) });
  if (!res.ok) throw await failure(res);
  const split = new LineSplitter();
  deliver(parseLines([...split.push(await res.text()), ...split.end()]), sink, () => {});
}

/** After this many streams in a row that never opened, `auto` polls instead. */
const STREAM_TRIES = 3;
/** While polling in `auto`, try streaming again every this many polls. */
const POLLS_BEFORE_RETRY = 10;
/** A stream that lasted this long was healthy: the pause before the next starts again from 1 s. */
const HEALTHY_MS = 30_000;

export const ntfy: NotifyProvider = {
  id: 'ntfy',
  configured: (o) => validTopics(o.topics).length > 0 && !!o.url.trim(),
  topics: (o) => validTopics(o.topics),
  async run(o, sink, deps) {
    const sleep = deps.sleep ?? defaultSleep;
    const backoff = deps.backoffMs ?? defaultBackoff;
    const pollMs = deps.pollMs ?? 60_000;
    let mode: 'stream' | 'poll' = o.mode === 'poll' ? 'poll' : 'stream';
    let attempt = 0;
    let unopened = 0;
    let polls = 0;
    while (!deps.signal.aborted) {
      if (mode === 'stream') {
        let open = false;
        const started = Date.now();
        try {
          sink.status({ state: 'connecting' });
          await streamOnce(o, sink, deps, () => {
            open = true;
            attempt = 0;
            sink.status({ state: 'live' });
          });
          if (deps.signal.aborted) return;
          // The server ended it (a restart, a proxy's time limit): open it again.
          if (open && Date.now() - started > HEALTHY_MS) attempt = 0;
          throw new Error('stream closed');
        } catch (err) {
          if (deps.signal.aborted) return;
          if (err instanceof AuthError) {
            sink.status({ state: 'auth', error: err.message });
            deps.log?.(`refused: ${err.message}`);
            return;
          }
          unopened = open ? 0 : unopened + 1;
          if (o.mode === 'auto' && unopened >= STREAM_TRIES) {
            deps.log?.(`streaming didn't work (${shortError(err)}): polling instead`);
            mode = 'poll';
            polls = 0;
            continue;
          }
          const wait = backoff(attempt++);
          sink.status({ state: 'retrying', error: shortError(err), retryAt: Date.now() + wait });
          await sleep(wait, deps.signal);
        }
        continue;
      }
      try {
        await pollOnce(o, sink, { ...deps, signal: AbortSignal.any([deps.signal, AbortSignal.timeout(30_000)]) });
        attempt = 0;
        sink.status({ state: 'polling' });
        await sleep(pollMs, deps.signal);
      } catch (err) {
        if (deps.signal.aborted) return;
        if (err instanceof AuthError) {
          sink.status({ state: 'auth', error: err.message });
          return;
        }
        const wait = Math.max(pollMs, backoff(attempt++));
        sink.status({ state: 'retrying', error: shortError(err), retryAt: Date.now() + wait });
        await sleep(wait, deps.signal);
      }
      if (o.mode === 'auto' && ++polls >= POLLS_BEFORE_RETRY) {
        mode = 'stream';
        unopened = STREAM_TRIES - 1;
      }
    }
  },
};
