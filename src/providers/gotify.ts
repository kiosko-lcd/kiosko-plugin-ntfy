/**
 * Gotify (https://gotify.net), self-hosted: a client token reads the
 * applications (their names are the "topics" here) and the latest messages
 * over REST, then `/stream`, a WebSocket that sends each new message as
 * JSON. When the WebSocket closes, it is opened again after a pause that
 * doubles up to a minute, and what came meanwhile is read over REST first,
 * so nothing is lost. Gotify's priorities (0–10) become ntfy's 1–5 the way
 * the Gotify app treats them: 0 min, 1–3 low, 4–7 default, 8–9 high, 10 urgent.
 */
import { cleanText, plainMarkdown } from '../text.ts';
import type { Message, Priority } from '../types.ts';
import { AuthError, baseUrl, defaultBackoff, defaultSleep, shortError, type ConnDeps, type NotifyProvider, type ProviderOptions, type Sink, type WsLike } from './provider.ts';

/** A message as Gotify's REST API and WebSocket send it. */
export interface GotifyMessage {
  id: number;
  appid: number;
  message: string;
  title?: string;
  priority?: number;
  date: string;
  extras?: Record<string, Record<string, unknown>>;
}

export function gotifyPriority(p: number | undefined): Priority {
  const n = typeof p === 'number' && Number.isFinite(p) ? p : 0;
  if (n <= 0) return 1;
  if (n <= 3) return 2;
  if (n <= 7) return 3;
  if (n <= 9) return 4;
  return 5;
}

const IMAGE_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

/** A Gotify message in the plugin's terms; `apps` names the applications by id. */
export function gotifyToMessage(g: GotifyMessage, apps: ReadonlyMap<number, string>): Message {
  const display = g.extras?.['client::display'] as { contentType?: string } | undefined;
  const note = g.extras?.['client::notification'] as { click?: { url?: string }; bigImageUrl?: string } | undefined;
  const raw = cleanText(typeof g.message === 'string' ? g.message : '');
  const body = display?.contentType === 'text/markdown' ? plainMarkdown(raw) : raw;
  const topic = apps.get(g.appid) ?? `app ${g.appid}`;
  const id = String(g.id);
  const m: Message = { id, key: id, time: Date.parse(g.date) || Date.now(), topic, priority: gotifyPriority(g.priority), tags: [] };
  // Gotify fills an empty title with the application's name: that's the topic already.
  const title = typeof g.title === 'string' ? cleanText(g.title) : '';
  if (title && title !== topic) m.title = title;
  if (body) m.body = body;
  if (typeof note?.click?.url === 'string') m.click = note.click.url;
  if (typeof note?.bigImageUrl === 'string' && /^https?:\/\//.test(note.bigImageUrl)) {
    const name = note.bigImageUrl.split(/[?#]/)[0]!.split('/').pop() || 'image';
    const type = IMAGE_EXT[name.split('.').pop()?.toLowerCase() ?? ''];
    m.attachment = { name, url: note.bigImageUrl, ...(type ? { type } : {}) };
  }
  return m;
}

export function wsUrl(url: string, token: string): string {
  const u = new URL(`${baseUrl(url)}/stream`);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.searchParams.set('token', token.trim());
  return u.toString();
}

async function getJson<T>(deps: ConnDeps, o: ProviderOptions, path: string): Promise<T> {
  const res = await deps.fetch(`${baseUrl(o.url)}${path}`, {
    headers: { 'x-gotify-key': o.token.trim(), 'user-agent': deps.agent, accept: 'application/json' },
    signal: AbortSignal.any([deps.signal, AbortSignal.timeout(20_000)]),
  });
  if (res.status === 401 || res.status === 403) throw new AuthError(`HTTP ${res.status}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function readApps(deps: ConnDeps, o: ProviderOptions): Promise<Map<number, string>> {
  const list = await getJson<{ id: number; name: string }[]>(deps, o, '/application');
  return new Map((Array.isArray(list) ? list : []).map((a) => [a.id, a.name]));
}

/** Waits for the WebSocket to close (resolves) or fail to open (rejects), handing each message to `onMessage`. */
function socket(deps: ConnDeps, o: ProviderOptions, onOpen: () => void, onMessage: (g: GotifyMessage) => void): Promise<void> {
  const W = deps.WebSocket ?? (globalThis as { WebSocket?: new (url: string) => WsLike }).WebSocket;
  if (!W) return Promise.reject(new Error('this Node has no WebSocket (Node 22 or newer is needed)'));
  return new Promise((resolve, reject) => {
    let opened = false;
    const ws = new W(wsUrl(o.url, o.token));
    const stop = () => ws.close(1000);
    deps.signal.addEventListener('abort', stop, { once: true });
    const end = (err?: Error) => {
      deps.signal.removeEventListener('abort', stop);
      if (err && !opened) reject(err);
      else resolve();
    };
    ws.addEventListener('open', () => {
      opened = true;
      onOpen();
    });
    ws.addEventListener('message', (ev) => {
      try {
        const g = JSON.parse(String(ev.data)) as GotifyMessage;
        if (g && typeof g.id === 'number') onMessage(g);
      } catch {
        /* not a message */
      }
    });
    ws.addEventListener('error', (ev) => end(new Error(ev.message || 'websocket error')));
    ws.addEventListener('close', (ev) => end(new Error(`closed${ev.code ? ` ${ev.code}` : ''}`)));
  });
}

export const gotify: NotifyProvider = {
  id: 'gotify',
  configured: (o) => !!o.url.trim() && !!o.token.trim(),
  topics: () => [],
  async run(o, sink, deps) {
    const sleep = deps.sleep ?? defaultSleep;
    const backoff = deps.backoffMs ?? defaultBackoff;
    let attempt = 0;
    let apps = new Map<number, string>();
    const give = (g: GotifyMessage) => {
      const last = Number(sink.lastId() ?? 0);
      if (g.id <= last) return;
      sink.event({ kind: 'message', message: gotifyToMessage(g, apps) });
    };
    while (!deps.signal.aborted) {
      try {
        sink.status({ state: 'connecting' });
        apps = await readApps(deps, o);
        // What came while it was away (or the latest ones, the first time), oldest first.
        const page = await getJson<{ messages?: GotifyMessage[] }>(deps, o, '/message?limit=50');
        for (const g of [...(page.messages ?? [])].sort((a, b) => a.id - b.id)) give(g);
        await socket(
          deps,
          o,
          () => {
            attempt = 0;
            sink.status({ state: 'live' });
          },
          (g) => {
            if (apps.has(g.appid)) return give(g);
            // A new application: learn its name, then show the message.
            readApps(deps, o).then((a) => ((apps = a), give(g)), () => give(g));
          },
        );
        if (deps.signal.aborted) return;
        throw new Error('closed');
      } catch (err) {
        if (deps.signal.aborted) return;
        if (err instanceof AuthError) {
          sink.status({ state: 'auth', error: err.message });
          deps.log?.(`refused: ${err.message}`);
          return;
        }
        const wait = backoff(attempt++);
        sink.status({ state: 'retrying', error: shortError(err), retryAt: Date.now() + wait });
        await sleep(wait, deps.signal);
      }
    }
  },
};
