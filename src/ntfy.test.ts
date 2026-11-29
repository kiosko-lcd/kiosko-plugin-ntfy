/**
 * ntfy: the NDJSON stream as a real ntfy 2.38 sends it (fixtures captured
 * from its Docker image), the subscribe URL, logging in, and the connection
 * itself against a fake server: reconnecting with `since=<last id>`,
 * stopping on a refused login, falling back to polling.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { authHeaders, LineSplitter, ntfy, ntfyEvent, parseLines, subscribeUrl, validTopics, type NtfyEvent, type ProviderOptions } from './providers/index.ts';
import { MessageStore, type StoreEvent } from './store.ts';
import type { Message } from './types.ts';

const FIX = join(import.meta.dirname, 'fixtures');
const fixture = (name: string) => readFileSync(join(FIX, name), 'utf8');
const lines = (name: string) => fixture(name).split('\n').filter((l) => l.trim());
const messages = (events: NtfyEvent[]) => events.filter((e): e is Extract<NtfyEvent, { kind: 'message' }> => e.kind === 'message').map((e) => e.message);

const OPTS: ProviderOptions = { provider: 'ntfy', url: 'https://ntfy.example.com', topics: ['kiosko-a', 'kiosko-b'], token: '', user: '', password: '', sinceMs: 0, mode: 'auto' };

test('the stream: open, then every kind of message ntfy sends, with their fields', () => {
  const events = parseLines(lines('ntfy-stream.ndjson'));
  assert.deepEqual(events.map((e) => e.kind), ['open', 'message', 'message', 'message', 'message', 'message', 'message', 'message', 'message', 'delete', 'clear']);
  const m = messages(events);
  assert.deepEqual(m[0], { id: '7oF8YTuiSUQh', key: '7oF8YTuiSUQh', time: 1795911543000, topic: 'kiosko-a', priority: 3, tags: [], body: 'backup ok', expires: 1795954743000 });
  const high = m[1]!;
  assert.equal(high.title, 'Disk almost full');
  assert.equal(high.priority, 4);
  assert.deepEqual(high.tags, ['warning', 'floppy_disk']);
  const urgent = m[2]!;
  assert.equal(urgent.priority, 5);
  assert.equal(urgent.topic, 'kiosko-b');
  assert.equal(urgent.click, 'https://example.com/cam');
  assert.deepEqual(urgent.actions, ['Open camera', 'Close door']);
  assert.equal(m[3]!.title, '备份完成');
  assert.equal(m[3]!.body, '服务器 alpha 已完成每日备份，用时 3 分钟。');
  // An attachment by URL: no type or size from the server.
  assert.deepEqual(m[4]!.attachment, { name: 'report.pdf', url: 'https://example.com/report.pdf' });
  // Markdown as plain text, priority 1.
  assert.equal(m[5]!.body, 'low priority markdown');
  assert.equal(m[5]!.priority, 1);
  // Updates of one notification share the sequence id as their key.
  assert.deepEqual([m[6]!.key, m[7]!.key], ['job-42', 'job-42']);
  const del = events[9] as StoreEvent;
  assert.deepEqual(del, { kind: 'delete', id: 'wFRDAdZtcZzI', key: 'job-42', topic: 'kiosko-a' });
  assert.deepEqual(events[10], { kind: 'clear', id: 'pFjYDcr2Xlwv', key: 'job-42', topic: 'kiosko-a' });
});

test('an uploaded picture: type, size, expiry and URL; ntfy\'s "You received a file" is left out', () => {
  const [m] = messages(parseLines(lines('ntfy-attachment.ndjson')));
  assert.deepEqual(m!.attachment, { name: 'cam.png', type: 'image/png', size: 35669, url: 'http://127.0.0.1:37480/file/NYU4mSpXABRE.png', expires: 1795922354000 });
  assert.equal(m!.body, undefined);
  assert.equal(m!.title, 'Motion in the garden');
});

test('keepalives and unknown events are not messages; what is not JSON is skipped', () => {
  assert.deepEqual(parseLines(lines('ntfy-keepalive.ndjson')).map((e) => e.kind), ['open', 'keepalive']);
  assert.deepEqual(parseLines(['<html>proxy</html>', '{"id":"x","event":"poll_request","topic":"a"}', '{"no":"event"}']), [{ kind: 'other', event: 'poll_request' }]);
  assert.equal(ntfyEvent(null), null);
  // A priority out of range is the default; a terminal's colour codes are stripped.
  const e = ntfyEvent({ id: 'a', time: 1, event: 'message', topic: 't', message: '\u001b[31mred\u001b[0m', priority: 9 });
  assert.equal(e?.kind === 'message' && e.message.priority, 3);
  assert.equal(e?.kind === 'message' && e.message.body, 'red');
});

test('lines cut anywhere, a Chinese character split between two reads included', () => {
  const bytes = Buffer.from(fixture('ntfy-stream.ndjson'), 'utf8');
  const s = new LineSplitter();
  const got: string[] = [];
  // Three bytes at a time: every multi-byte character is split somewhere.
  for (let i = 0; i < bytes.length; i += 3) got.push(...s.push(bytes.subarray(i, i + 3)));
  got.push(...s.end());
  assert.deepEqual(got, lines('ntfy-stream.ndjson'));
  assert.ok(got.some((l) => l.includes('服务器 alpha 已完成每日备份')));
  // A last line without its newline still counts at the end.
  const t = new LineSplitter();
  assert.deepEqual(t.push('{"a":1}\n{"b"'), ['{"a":1}']);
  assert.deepEqual(t.push(':2}'), []);
  assert.deepEqual(t.end(), ['{"b":2}']);
});

test('replayed into the store: the update replaces, the delete removes, the clear marks read', () => {
  const store = new MessageStore(50);
  for (const e of parseLines(lines('ntfy-stream.ndjson'))) if (e.kind === 'message' || e.kind === 'delete' || e.kind === 'clear') store.apply(e);
  // job-42 was updated and then deleted: gone, and the rest are there newest first.
  assert.equal(store.messages.some((m) => m.key === 'job-42'), false);
  assert.equal(store.messages.length, 6);
  assert.equal(store.lastId, 'pFjYDcr2Xlwv');
  const s2 = new MessageStore(50);
  const ev = parseLines(lines('ntfy-stream.ndjson')).filter((e): e is StoreEvent => e.kind === 'message' || e.kind === 'clear');
  for (const e of ev) s2.apply(e);
  const job = s2.messages.filter((m) => m.key === 'job-42');
  assert.deepEqual(job.map((m) => [m.body, m.read]), [['Job 42 done', true]]);
  // The same message again (a reconnect that asked a little too far back) changes nothing.
  assert.equal(s2.apply(ev[0]!), false);
});

test('the store keeps the newest `max`, newest first, and drops what expired', () => {
  const s = new MessageStore(3);
  const msg = (id: string, time: number, expires?: number): Message => ({ id, key: id, time, topic: 't', priority: 3, tags: [], ...(expires ? { expires } : {}) });
  for (const [i, m] of [msg('a', 10), msg('b', 30), msg('c', 20, 100), msg('d', 40)].entries()) assert.equal(s.apply({ kind: 'message', message: m }), true, String(i));
  assert.deepEqual(s.messages.map((m) => m.id), ['d', 'b', 'c']);
  assert.equal(s.prune(99), false);
  assert.equal(s.prune(100), true);
  assert.deepEqual(s.messages.map((m) => m.id), ['d', 'b']);
});

test('the subscribe URL: topics, since the last id, a window, or polling', () => {
  assert.equal(subscribeUrl(OPTS, undefined, false), 'https://ntfy.example.com/kiosko-a,kiosko-b/json');
  assert.equal(subscribeUrl(OPTS, 'abc123', false), 'https://ntfy.example.com/kiosko-a,kiosko-b/json?since=abc123');
  assert.equal(subscribeUrl({ ...OPTS, sinceMs: 12 * 3_600_000 }, undefined, false), 'https://ntfy.example.com/kiosko-a,kiosko-b/json?since=43200s');
  assert.equal(subscribeUrl({ ...OPTS, url: 'ntfy.sh/' }, undefined, true), 'https://ntfy.sh/kiosko-a,kiosko-b/json?poll=1&since=latest');
  // Names ntfy wouldn't take are left out.
  assert.deepEqual(validTopics(['ok', ' spaced ', 'bad/one', 'ok', 'a'.repeat(65), '']), ['ok', 'spaced']);
});

test('logging in: a token, or a user and password', () => {
  assert.deepEqual(authHeaders({ token: ' tk_abc ', user: 'phil', password: 'x' }), { authorization: 'Bearer tk_abc' });
  assert.deepEqual(authHeaders({ token: '', user: 'phil', password: 'secret123' }), { authorization: `Basic ${Buffer.from('phil:secret123').toString('base64')}` });
  assert.deepEqual(authHeaders({ token: '', user: '', password: '' }), {});
});

/** A fake ntfy: each call to `fetch` takes the next answer. */
function fakeServer(answers: ((url: string, init: RequestInit) => Response | Promise<Response>)[]) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: (init.headers ?? {}) as Record<string, string> });
    const next = answers.shift();
    if (!next) return new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    return next(url, init);
  }) as unknown as typeof fetch;
  return { fetch: f, calls };
}

const ndjson = (body: string, status = 200) => () => new Response(body, { status, headers: { 'content-type': 'application/x-ndjson' } });

function recorder() {
  const store = new MessageStore(50);
  const states: string[] = [];
  return {
    store,
    states,
    sink: {
      event: (e: StoreEvent) => void store.apply(e),
      status: (s: { state: string }) => void states.push(s.state),
      lastId: () => store.lastId,
    },
  };
}

test('stream: a dropped stream is opened again from the last id, and nothing is lost', async () => {
  const all = lines('ntfy-stream.ndjson');
  const ac = new AbortController();
  const srv = fakeServer([ndjson(`${all.slice(0, 3).join('\n')}\n`), () => Promise.reject(Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } })), ndjson(`${[all[0], ...all.slice(3, 6)].join('\n')}\n`)]);
  const r = recorder();
  const run = ntfy.run({ ...OPTS, token: 'tk_x' }, r.sink, { fetch: srv.fetch, signal: ac.signal, agent: 'test', sleep: async () => {}, backoffMs: () => 0 });
  while (r.store.messages.length < 5) await new Promise((res) => setTimeout(res, 5));
  ac.abort();
  await run;
  assert.equal(srv.calls[0]!.url, 'https://ntfy.example.com/kiosko-a,kiosko-b/json');
  assert.equal(srv.calls[0]!.headers.authorization, 'Bearer tk_x');
  assert.equal(srv.calls[1]!.url, 'https://ntfy.example.com/kiosko-a,kiosko-b/json?since=BneQsvAsogau');
  assert.equal(srv.calls[2]!.url, 'https://ntfy.example.com/kiosko-a,kiosko-b/json?since=BneQsvAsogau');
  assert.deepEqual(r.store.messages.map((m) => m.id).sort(), ['5yzqIt29OsWf', '7oF8YTuiSUQh', 'BfU7vSEfsNod', 'BneQsvAsogau', 'WKZ5U00pvQdK'].sort());
  assert.ok(r.states.includes('live') && r.states.includes('retrying'), r.states.join());
});

test('stream: a refused login stops trying (401 and 403), and says so', async () => {
  for (const name of ['ntfy-401.json', 'ntfy-403.json']) {
    const body = fixture(name);
    const srv = fakeServer([() => new Response(body, { status: Number(JSON.parse(body).http) })]);
    const r = recorder();
    await ntfy.run({ ...OPTS, user: 'phil', password: 'wrong' }, r.sink, { fetch: srv.fetch, signal: new AbortController().signal, agent: 'test', sleep: async () => {} });
    assert.equal(r.states.at(-1), 'auth');
    assert.equal(srv.calls.length, 1);
  }
});

test('auto: a stream that never opens (a proxy holding it back) falls back to polling', async () => {
  const ac = new AbortController();
  const bad = () => new Response('<html>gateway timeout</html>', { status: 200 });
  const poll = lines('ntfy-poll-all.ndjson').join('\n');
  const srv = fakeServer([bad, bad, bad, ndjson(poll)]);
  const r = recorder();
  const run = ntfy.run(OPTS, r.sink, { fetch: srv.fetch, signal: ac.signal, agent: 'test', sleep: async (_ms, s) => void (r.states.at(-1) === 'polling' && ac.abort()), backoffMs: () => 0 });
  await run;
  assert.equal(srv.calls[3]!.url, 'https://ntfy.example.com/kiosko-a,kiosko-b/json?poll=1&since=latest');
  assert.equal(r.states.at(-1), 'polling');
  assert.ok(r.store.messages.some((m) => m.id === 'NYU4mSpXABRE'));
  // The deleted one is gone; the cleared sequence is read.
  assert.equal(r.store.messages.some((m) => m.id === '7oF8YTuiSUQh'), false);
});
