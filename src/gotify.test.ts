/**
 * Gotify: messages as a real Gotify 3.1 sends them (fixtures from its Docker
 * image), its priorities on ntfy's scale, and the connection against a fake
 * server: applications and the latest messages over REST, then the
 * WebSocket; what came while it was away read again after a reconnect; a
 * refused token stops it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gotify, gotifyPriority, gotifyToMessage, wsUrl, type GotifyMessage, type ProviderOptions, type WsLike } from './providers/index.ts';
import { MessageStore, type StoreEvent } from './store.ts';

const FIX = join(import.meta.dirname, 'fixtures');
const json = <T>(name: string) => JSON.parse(readFileSync(join(FIX, name), 'utf8')) as T;
const streamed = readFileSync(join(FIX, 'gotify-stream.ndjson'), 'utf8').split('\n').filter((l) => l.trim());
const APPS = new Map([[1, 'backup']]);
const OPTS: ProviderOptions = { provider: 'gotify', url: 'http://gotify.local', topics: [], token: 'Cxyz', user: '', password: '', sinceMs: 0, mode: 'auto' };

test('priorities 0–10 on ntfy\'s 1–5, the way the Gotify app treats them', () => {
  assert.deepEqual([0, 1, 3, 4, 5, 7, 8, 9, 10, 15, undefined].map((p) => gotifyPriority(p)), [1, 2, 2, 3, 3, 3, 4, 4, 5, 5, 1]);
});

test('messages from the WebSocket: the application as topic, Markdown as text, click and big image', () => {
  const [plain, md, untitled] = streamed.map((l) => gotifyToMessage(JSON.parse(l) as GotifyMessage, APPS));
  assert.deepEqual(plain, { id: '1', key: '1', time: Date.parse('2026-11-29T00:20:39.688446914Z'), topic: 'backup', priority: 2, tags: [], title: 'Backup', body: 'Backup ok' });
  assert.equal(md!.body, '92% used on /');
  assert.equal(md!.priority, 4);
  assert.equal(md!.click, 'https://nas.local');
  assert.deepEqual(md!.attachment, { name: 'defaultapp.png', url: 'http://127.0.0.1:37481/static/defaultapp.png', type: 'image/png' });
  // Gotify puts the application's name as the title when there is none: not repeated.
  assert.equal(untitled!.title, undefined);
  assert.equal(untitled!.body, '无标题消息');
  assert.equal(gotifyToMessage(JSON.parse(streamed[0]!), new Map()).topic, 'app 1');
});

test('the REST page has the same messages, newest first', () => {
  const page = json<{ messages: GotifyMessage[] }>('gotify-messages.json');
  assert.deepEqual(page.messages.map((m) => m.id), [3, 2, 1]);
  assert.deepEqual(json<{ id: number; name: string }[]>('gotify-applications.json').map((a) => [a.id, a.name]), [[1, 'backup']]);
});

test('the WebSocket address: ws or wss, with the client token', () => {
  assert.equal(wsUrl('http://gotify.local:8080/', 'C1'), 'ws://gotify.local:8080/stream?token=C1');
  assert.equal(wsUrl('https://push.example.com/gotify', 'C2'), 'wss://push.example.com/gotify/stream?token=C2');
});

/** A fake Gotify: REST answers from the fixtures, and WebSockets the test drives. */
function fakeGotify(o: { status?: number } = {}) {
  const sockets: FakeWs[] = [];
  const calls: { url: string; key: string }[] = [];
  const page = json<{ messages: GotifyMessage[] }>('gotify-messages.json');
  class FakeWs implements WsLike {
    private on: Record<string, ((ev: { data?: unknown; code?: number }) => void)[]> = {};
    url: string;
    constructor(url: string) {
      this.url = url;
      sockets.push(this);
      queueMicrotask(() => this.emit('open', {}));
    }
    emit(type: string, ev: { data?: unknown; code?: number }) {
      for (const fn of this.on[type] ?? []) fn(ev);
    }
    addEventListener(type: string, fn: (ev: { data?: unknown; code?: number }) => void) {
      (this.on[type] ??= []).push(fn);
    }
    close() {
      this.emit('close', { code: 1000 });
    }
  }
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, key: (init.headers as Record<string, string>)['x-gotify-key']! });
    if (o.status) return new Response('{"error":"Unauthorized"}', { status: o.status });
    if (url.endsWith('/application')) return Response.json(json('gotify-applications.json'));
    return Response.json(page);
  }) as unknown as typeof fetch;
  return { fetch: f, sockets, calls, WebSocket: FakeWs, page };
}

test('connects: applications, the latest messages, then live ones; a reconnect reads what it missed, once', async () => {
  const srv = fakeGotify();
  const store = new MessageStore(50);
  const states: string[] = [];
  const ac = new AbortController();
  const sink = { event: (e: StoreEvent) => void store.apply(e), status: (s: { state: string }) => void states.push(s.state), lastId: () => store.lastId };
  const run = gotify.run(OPTS, sink, { fetch: srv.fetch, signal: ac.signal, agent: 'test', WebSocket: srv.WebSocket, sleep: async () => {}, backoffMs: () => 0 });
  const until = async (ok: () => boolean) => {
    while (!ok()) await new Promise((r) => setTimeout(r, 2));
  };
  await until(() => srv.sockets.length === 1 && states.at(-1) === 'live');
  assert.equal(srv.sockets[0]!.url, 'ws://gotify.local/stream?token=Cxyz');
  assert.deepEqual(srv.calls.map((c) => [c.url, c.key]), [['http://gotify.local/application', 'Cxyz'], ['http://gotify.local/message?limit=50', 'Cxyz']]);
  assert.deepEqual(store.messages.map((m) => m.id), ['3', '2', '1']);
  // A live one.
  srv.sockets[0]!.emit('message', { data: JSON.stringify({ id: 4, appid: 1, message: 'Disk full', title: 'NAS', priority: 10, date: '2026-11-29T00:30:00Z' }) });
  assert.equal(store.messages[0]!.priority, 5);
  // The socket drops; meanwhile a fifth came: read over REST before the new socket, the others not twice.
  srv.page.messages.unshift({ id: 5, appid: 1, message: 'Back up', title: 'NAS', priority: 5, date: '2026-11-29T00:31:00Z' }, { id: 4, appid: 1, message: 'Disk full', title: 'NAS', priority: 10, date: '2026-11-29T00:30:00Z' });
  srv.sockets[0]!.emit('close', { code: 1006 });
  await until(() => srv.sockets.length === 2 && states.at(-1) === 'live');
  assert.deepEqual(store.messages.map((m) => m.id), ['5', '4', '3', '2', '1']);
  assert.ok(states.includes('retrying'));
  ac.abort();
  await run;
});

test('a refused client token stops it, without opening the WebSocket', async () => {
  const srv = fakeGotify({ status: 401 });
  const states: string[] = [];
  await gotify.run(OPTS, { event: () => {}, status: (s) => void states.push(s.state), lastId: () => undefined }, { fetch: srv.fetch, signal: new AbortController().signal, agent: 'test', WebSocket: srv.WebSocket, sleep: async () => {} });
  assert.equal(states.at(-1), 'auth');
  assert.equal(srv.sockets.length, 0);
  assert.equal(gotify.configured({ ...OPTS, token: '' }), false);
});
