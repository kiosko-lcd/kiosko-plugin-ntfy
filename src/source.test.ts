/**
 * The source against a fake ntfy: what it emits, what it keeps in the RAM
 * cache folder (and that the data folder is never written, however many
 * messages come), how a restart shows the cached messages at once and
 * resumes from the last id, the pictures of the newest messages, and
 * privacy applied before anything is kept.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBaseContext, validate } from '@kiosko/sdk';
import { MessageCache } from './cache.ts';
import { messagesSource, sourceOptions, startWatch, type WatchDeps } from './source.ts';
import type { NotifyData } from './types.ts';

const FIX = join(import.meta.dirname, 'fixtures');
const stream = readFileSync(join(FIX, 'ntfy-stream.ndjson'), 'utf8');
const attachment = readFileSync(join(FIX, 'ntfy-attachment.ndjson'), 'utf8');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082', 'hex');

function dirs() {
  const root = mkdtempSync(join(tmpdir(), 'ntfy-src-'));
  return { root, dataDir: join(root, 'data'), cacheDir: join(root, 'cache') };
}

function ctxOf(d: { dataDir: string; cacheDir: string }, options: Record<string, unknown>, signal = new AbortController().signal) {
  return { ...createBaseContext({ now: Date.now(), locale: 'en', dataDir: d.dataDir, cacheDir: d.cacheDir }), options: validate(sourceOptions, options).value, signal, intervalMs: 60_000, timeoutMs: 30_000 };
}

/** A fake ntfy: the stream answers given, then a stream that never ends; files by URL. */
function server(streams: string[], files: Record<string, Buffer> = {}) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: (init.headers ?? {}) as Record<string, string> });
    if (files[url]) return new Response(new Uint8Array(files[url]), { headers: { 'content-type': 'image/png', 'content-length': String(files[url].length) } });
    const body = streams.shift();
    if (body !== undefined) {
      // The stream stays open after its lines, like ntfy's.
      const s = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode(body));
          init.signal?.addEventListener('abort', () => c.error(new Error('aborted')));
        },
      });
      return new Response(s, { headers: { 'content-type': 'application/x-ndjson' } });
    }
    return new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
  }) as unknown as typeof fetch;
  return { fetch: f, calls };
}

/**
 * The fixtures' own time: just after they were captured. Their messages
 * expire 12 h later and the picture 3 h later, as ntfy said; the source
 * drops what expired, so its clock is set to theirs, not the machine's.
 */
const NOW = 1795911600_000;
const fast: WatchDeps = { emitDelayMs: 0, saveDelayMs: 5, sleep: async () => {}, backoffMs: () => 0, now: () => NOW };

async function until<T>(get: () => T | undefined, what: string, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = get();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

const OPTS = { url: 'http://127.0.0.1:37480', topics: ['kiosko-a', 'kiosko-b'], sinceMs: 0 };

test('messages are emitted, kept in the RAM cache folder, and never written to the data folder', async (t) => {
  const d = dirs();
  t.after(() => rmSync(d.root, { recursive: true, force: true }));
  const srv = server([stream]);
  let last: NotifyData | undefined;
  const stop = startWatch(ctxOf(d, OPTS) as never, (x) => void (last = x), { ...fast, fetch: srv.fetch });
  t.after(stop);
  const data = await until(() => (last?.messages.length === 6 ? last : undefined), 'six messages');
  assert.equal(data.state, 'live');
  assert.equal(data.server, '127.0.0.1:37480');
  assert.deepEqual(data.topics, ['kiosko-a', 'kiosko-b']);
  const file = join(d.cacheDir, 'messages.json');
  // Stopping resolves once the last write is on disk.
  await stop();
  const saved = JSON.parse(readFileSync(file, 'utf8')) as { lastId: string; messages: { id: string }[] };
  assert.equal(saved.lastId, 'pFjYDcr2Xlwv');
  assert.equal(saved.messages.length, 6);
  // Only the cache file (and no temporary one left behind) in the cache; nothing at all in the data folder.
  assert.deepEqual(readdirSync(d.cacheDir), ['messages.json']);
  assert.equal(existsSync(d.dataDir), false);
});

test('a restart shows the cached messages before the server answers, and resumes from the last id', async (t) => {
  const d = dirs();
  t.after(() => rmSync(d.root, { recursive: true, force: true }));
  const first = server([stream]);
  let a: NotifyData | undefined;
  const stop = startWatch(ctxOf(d, OPTS) as never, (x) => void (a = x), { ...fast, fetch: first.fetch });
  t.after(stop);
  await until(() => a?.messages.length === 6, 'the first run');
  await stop();
  // The server doesn't answer this time.
  const second = server([]);
  let b: NotifyData | undefined;
  const stop2 = startWatch(ctxOf(d, OPTS) as never, (x) => void (b = x), { ...fast, fetch: second.fetch });
  t.after(stop2);
  const data = await until(() => (b?.messages.length ? b : undefined), 'the cached messages');
  assert.equal(data.messages.length, 6);
  assert.equal(data.state, 'connecting');
  await until(() => second.calls.length, 'the stream');
  assert.equal(second.calls[0]!.url, 'http://127.0.0.1:37480/kiosko-a,kiosko-b/json?since=pFjYDcr2Xlwv');
  await stop2();
  // Other topics: the cache is someone else's, and the first connection asks for the window instead.
  const third = server([]);
  let c: NotifyData | undefined;
  const stop3 = startWatch(ctxOf(d, { ...OPTS, topics: ['other'], sinceMs: 3_600_000 }) as never, (x) => void (c = x), { ...fast, fetch: third.fetch });
  t.after(stop3);
  await until(() => third.calls.length, 'the stream');
  assert.equal(third.calls[0]!.url, 'http://127.0.0.1:37480/other/json?since=3600s');
  assert.equal(c?.messages.length ?? 0, 0);
  await stop3();
});

test('pictures of the newest messages, into the cache folder, with the login only for the server itself', async (t) => {
  const d = dirs();
  t.after(() => rmSync(d.root, { recursive: true, force: true }));
  const url = 'http://127.0.0.1:37480/file/NYU4mSpXABRE.png';
  const srv = server([attachment], { [url]: PNG });
  let last: NotifyData | undefined;
  const stop = startWatch(ctxOf(d, { ...OPTS, token: 'tk_secret' }) as never, (x) => void (last = x), { ...fast, fetch: srv.fetch });
  t.after(stop);
  const data = await until(() => (last?.messages[0]?.attachment?.file ? last : undefined), 'the picture');
  const file = data.messages[0]!.attachment!.file!;
  assert.equal(file, join(d.cacheDir, 'thumbs', 'NYU4mSpXABRE.png'));
  assert.deepEqual(readFileSync(file), PNG);
  assert.equal(srv.calls.find((c) => c.url === url)!.headers.authorization, 'Bearer tk_secret');
  await stop();
  assert.equal(existsSync(d.dataDir), false);

  // The same picture on another host: no credentials sent there.
  const d2 = dirs();
  t.after(() => rmSync(d2.root, { recursive: true, force: true }));
  const other = 'https://files.example.com/cam.png';
  const srv2 = server([attachment.replace(url, other)], { [other]: PNG });
  let l2: NotifyData | undefined;
  const stop2 = startWatch(ctxOf(d2, { ...OPTS, token: 'tk_secret' }) as never, (x) => void (l2 = x), { ...fast, fetch: srv2.fetch });
  t.after(stop2);
  await until(() => l2?.messages[0]?.attachment?.file, 'the other picture');
  assert.equal(srv2.calls.find((c) => c.url === other)!.headers.authorization, undefined);
  await stop2();
});

test('a picture bigger than the limit is not downloaded', async (t) => {
  const d = dirs();
  t.after(() => rmSync(d.root, { recursive: true, force: true }));
  const url = 'http://127.0.0.1:37480/file/NYU4mSpXABRE.png';
  const srv = server([attachment], { [url]: PNG });
  let last: NotifyData | undefined;
  // 35 669 bytes said by the server, over 16 KB.
  const stop = startWatch(ctxOf(d, { ...OPTS, maxImageKb: 16 }) as never, (x) => void (last = x), { ...fast, fetch: srv.fetch });
  t.after(stop);
  await until(() => last?.messages.length, 'the message');
  await stop();
  assert.equal(srv.calls.some((c) => c.url === url), false);
  assert.equal(last!.messages[0]!.attachment!.file, undefined);
});

test('privacy is applied before anything is kept: no text in the data, nor in the cache file', async (t) => {
  const d = dirs();
  t.after(() => rmSync(d.root, { recursive: true, force: true }));
  const srv = server([stream]);
  let last: NotifyData | undefined;
  const stop = startWatch(ctxOf(d, { ...OPTS, hideBodies: true, privateTopics: ['kiosko-b'] }) as never, (x) => void (last = x), { ...fast, fetch: srv.fetch });
  t.after(stop);
  const data = await until(() => (last?.messages.length === 6 ? last : undefined), 'six messages');
  const file = join(d.cacheDir, 'messages.json');
  await stop();
  assert.ok(data.messages.every((m) => m.body === undefined && m.masked));
  const door = data.messages.find((m) => m.topic === 'kiosko-b')!;
  assert.deepEqual([door.title, door.masked, door.tags], [undefined, 'all', []]);
  const saved = readFileSync(file, 'utf8');
  for (const secret of ['backup ok', '/dev/sda1', 'Front door opened', 'Nobody is home', '服务器']) assert.ok(!saved.includes(secret), secret);
});

test('not set up: says so at once and connects nowhere', () => {
  const d = dirs();
  let last: NotifyData | undefined;
  const srv = server([]);
  startWatch(ctxOf(d, { topics: [] }) as never, (x) => void (last = x), { ...fast, fetch: srv.fetch })();
  assert.equal(last?.state, 'unconfigured');
  assert.equal(srv.calls.length, 0);
  startWatch(ctxOf(d, { provider: 'gotify', url: 'http://gotify.local' }) as never, (x) => void (last = x), { ...fast, fetch: srv.fetch })();
  assert.deepEqual([last?.state, last?.provider], ['unconfigured', 'gotify']);
  rmSync(d.root, { recursive: true, force: true });
});

test('the source: profiles, background alerts, topics to pick from', () => {
  assert.equal(messagesSource.profiles, true);
  assert.equal(messagesSource.background, true);
  const demo = messagesSource.demo!({ now: Date.now(), locale: 'en' });
  assert.deepEqual(messagesSource.choices!.topics!(demo, { locale: 'en', t: (x) => String(x) }).map((c) => c.value), ['home', 'servers', 'backups', 'github', 'phone']);
});

test('the cache file: two writers in a row never collide, and a load waits for the writes in flight', async (t) => {
  const d = dirs();
  t.after(() => rmSync(d.root, { recursive: true, force: true }));
  const msg = (id: string) => ({ id, key: id, time: NOW, topic: 't', priority: 3 as const, tags: [] });
  // The old source of a profile still writing while the new one (options changed) writes and reads the same file.
  const old = new MessageCache(d.cacheDir, 'sig', undefined, 60_000);
  const next = new MessageCache(d.cacheDir, 'sig', undefined, 60_000);
  old.schedule(() => ({ messages: [msg('a')], lastId: 'a' }));
  next.schedule(() => ({ messages: [msg('b'), msg('a')], lastId: 'b' }));
  const writes = [old.flush(), next.flush()];
  const loaded = await new MessageCache(d.cacheDir, 'sig').load();
  assert.deepEqual([loaded?.lastId, loaded?.messages.map((m) => m.id)], ['b', ['b', 'a']]);
  await Promise.all(writes);
  assert.deepEqual(readdirSync(d.cacheDir), ['messages.json']);
  // Nothing pending: flush resolves at once, and writes nothing.
  await next.flush();
  assert.deepEqual(readdirSync(d.cacheDir), ['messages.json']);
});
