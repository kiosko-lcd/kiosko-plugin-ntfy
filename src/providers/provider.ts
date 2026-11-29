/**
 * A provider: how one kind of server delivers its messages. The source,
 * its store, cache, alerts and every widget work with any of them; a new
 * one (say Pushover's Open Client, or Apprise) is a module here, listed in
 * `providers/index.ts`, with its options added to the source.
 */
import type { StoreEvent } from '../store.ts';
import type { ConnState } from '../types.ts';

/** The source's options, as the providers see them (each reads its own). */
export interface ProviderOptions {
  provider: string;
  url: string;
  /** ntfy: the topics. */
  topics: string[];
  /** ntfy: an access token (`tk_…`); Gotify: a client token. */
  token: string;
  /** ntfy: user and password, when there is no token. */
  user: string;
  password: string;
  /** ntfy: how far back to ask for on the first connection (0: only new ones). */
  sinceMs: number;
  /** ntfy: `auto` streams and falls back to polling; or always one of them. */
  mode: 'auto' | 'stream' | 'poll';
}

/** Where a connection reports to. */
export interface Sink {
  event(e: StoreEvent): void;
  status(s: { state: ConnState; error?: string; retryAt?: number }): void;
  /** The last event id the store has, to resume from. */
  lastId(): string | undefined;
}

/** WebSocket as Node ≥ 22 has it built in (the browser API). */
export interface WsLike {
  addEventListener(type: 'open' | 'message' | 'close' | 'error', fn: (ev: { data?: unknown; code?: number; reason?: string; message?: string }) => void): void;
  close(code?: number): void;
}

export interface ConnDeps {
  fetch: typeof fetch;
  /** Stops the connection for good (the source stops, options change). */
  signal: AbortSignal;
  agent: string;
  log?: (m: string) => void;
  /** Waits, or ends early when `signal` aborts. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Delay before reconnect attempt `n` (0, 1, 2…). Default: 1 s doubling to 60 s, ±20 %. */
  backoffMs?: (n: number) => number;
  /** How often to poll once streaming gave up. */
  pollMs?: number;
  /** A stream that sends nothing (not even ntfy's keepalive) for this long is dropped and opened again. */
  idleMs?: number;
  WebSocket?: new (url: string) => WsLike;
}

export interface NotifyProvider {
  id: 'ntfy' | 'gotify';
  /** Whether the options are enough to connect. */
  configured(o: ProviderOptions): boolean;
  /** The topics it subscribes to, for the widgets (Gotify: none known before the first answer). */
  topics(o: ProviderOptions): string[];
  /** Connects and stays connected (reconnecting) until `deps.signal` aborts. Never throws. */
  run(o: ProviderOptions, sink: Sink, deps: ConnDeps): Promise<void>;
}

/** The server refused the credentials: retrying won't help until they change. */
export class AuthError extends Error {}

export const defaultSleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });

export const defaultBackoff = (n: number): number => Math.min(60_000, 1000 * 2 ** Math.min(n, 6)) * (0.8 + Math.random() * 0.4);

/** "ECONNREFUSED", "HTTP 502", "timeout": a few words for the widgets. */
export function shortError(err: unknown): string {
  const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  if (e?.cause?.code) return e.cause.code;
  if (e?.name === 'TimeoutError') return 'timeout';
  const m = (e?.message ?? String(err)).replace(/^fetch failed$/, 'network error');
  return m.length > 60 ? `${m.slice(0, 59)}…` : m;
}

/** `ntfy.sh`, `192.168.1.5:8080`: the server for the widgets' small print. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The base URL without a trailing slash, `https://` added when there is no scheme. */
export function baseUrl(url: string): string {
  const u = url.trim().replace(/\/+$/, '');
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(u) ? u : `https://${u}`;
}
