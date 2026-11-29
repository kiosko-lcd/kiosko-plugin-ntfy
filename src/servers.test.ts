/**
 * Against real servers: an ntfy and a Gotify in Docker, started by
 * `npm run test:servers` (scripts/test-servers.mjs), which sets the
 * addresses below and removes the containers afterwards. Skipped by a
 * plain `npm test` (and in CI, which has no Docker on macOS or Windows).
 *
 * - ntfy: the stream with every priority, emoji tags and Chinese; a picture
 *   attachment downloaded for the thumbnail; a stream cut in the middle and
 *   opened again with `since=<last id>` (what was sent meanwhile arrives,
 *   once); a restart that resumes from the RAM cache; updates and deletions
 *   by sequence id; a protected topic with a token, and a wrong password.
 * - Gotify: an application, a client, messages over the WebSocket with
 *   their priorities on ntfy's scale.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBaseContext, validate } from '@kiosko/sdk';
import { messageAlerts } from './alerts.ts';
import { sourceOptions, startWatch, type WatchDeps } from './source.ts';
import type { NotifyData } from './types.ts';

const NTFY = process.env.NTFY_TEST_URL;
const NTFY_TOKEN = process.env.NTFY_TEST_TOKEN ?? '';
const NTFY_USER = process.env.NTFY_TEST_USER ?? '';
const NTFY_PASSWORD = process.env.NTFY_TEST_PASSWORD ?? '';
const GOTIFY = process.env.GOTIFY_TEST_URL;
const GOTIFY_ADMIN = process.env.GOTIFY_TEST_ADMIN ?? 'admin:admin';

const run = Math.random().toString(36).slice(2, 8);
const PNG = readFileSync(join(import.meta.dirname, 'fixtures', 'garden.png'));

function watch(options: Record<string, unknown>, cacheDir: string, deps: WatchDeps = {}) {
  const ctx = { ...createBaseContext({ now: Date.now(), locale: 'en', dataDir: join(cacheDir, '..', 'data'), cacheDir }), options: validate(sourceOptions, options).value, signal: new AbortController().signal, intervalMs: 60_000, timeoutMs: 30_000 };
  const seen: NotifyData[] = [];
  const stop = startWatch(ctx as never, (d) => void seen.push(d), { emitDelayMs: 20, saveDelayMs: 20, ...deps });
  return { seen, stop, last: () => seen.at(-1) };
}

async function until<T>(get: () => T | undefined | false, what: string, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = get();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

async function publish(topic: string, body: string | Buffer, headers: Record<string, string> = {}): Promise<{ id: string }> {
  const res = await fetch(`${NTFY}/${topic}`, { method: 'POST', body: new Uint8Array(typeof body === 'string' ? Buffer.from(body) : body), headers });
  assert.ok(res.ok, `publish ${res.status}`);
  return (await res.json()) as { id: string };
}

const tmp = () => mkdtempSync(join(tmpdir(), 'ntfy-it-'));

test('ntfy: the stream with every priority, emoji tags and Chinese, and the alerts they raise', { skip: !NTFY }, async (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const topic = `it-${run}-a`;
  const w = watch({ url: NTFY, topics: [topic], sinceMs: 0 }, join(dir, 'cache'));
  t.after(w.stop);
  await until(() => w.last()?.state === 'live', 'live');
  await publish(topic, 'backup ok');
  await publish(topic, '/dev/sda1 at 92%', { Title: 'Disk almost full', Priority: 'high', Tags: 'warning,floppy_disk' });
  await publish(topic, 'Nobody is home', { Title: 'Front door opened', Priority: 'urgent', Tags: 'rotating_light,door' });
  await publish(topic, '服务器 alpha 已完成每日备份。', { Title: `=?UTF-8?B?${Buffer.from('备份完成').toString('base64')}?=`, Tags: 'white_check_mark' });
  const d = await until(() => (w.last()?.messages.length === 4 ? w.last() : undefined), 'four messages');
  assert.deepEqual(d.messages.map((m) => m.priority), [3, 5, 4, 3]);
  assert.equal(d.messages[0]!.title, '备份完成');
  assert.equal(d.messages[0]!.body, '服务器 alpha 已完成每日备份。');
  assert.deepEqual(d.messages[1]!.tags, ['rotating_light', 'door']);
  const alerts = messageAlerts(d, { priorityWarn: 4, priorityAlert: 5, alertTopics: [], alertForMs: 30 * 60_000, quietStart: '', quietEnd: '', quietLevel: 'critical' }, Date.now());
  assert.deepEqual(alerts.map((a) => [a.id, a.level, a.icon]), [[d.messages[1]!.id, 'critical', 'siren'], [d.messages[2]!.id, 'warn', 'triangle-alert']]);
});

test('ntfy: a picture attachment, downloaded for the thumbnail into the cache folder', { skip: !NTFY }, async (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const topic = `it-${run}-pic`;
  const w = watch({ url: NTFY, topics: [topic], sinceMs: 0 }, join(dir, 'cache'));
  t.after(w.stop);
  await until(() => w.last()?.state === 'live', 'live');
  await publish(topic, PNG, { Filename: 'garden.png', Title: 'Motion in the garden', Priority: '4' });
  const d = await until(() => (w.last()?.messages[0]?.attachment?.file ? w.last() : undefined), 'the thumbnail');
  const a = d.messages[0]!.attachment!;
  assert.equal(a.type, 'image/png');
  assert.equal(a.size, PNG.length);
  assert.deepEqual(readFileSync(a.file!), PNG);
  assert.ok(a.file!.startsWith(join(dir, 'cache')));
  assert.equal(existsSync(join(dir, 'data')), false);
});

test('ntfy: a stream cut in the middle opens again with since=<last id>; what came meanwhile arrives once', { skip: !NTFY }, async (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const topic = `it-${run}-cut`;
  const urls: string[] = [];
  const cuts: AbortController[] = [];
  // A fetch that can be cut from outside, like a Wi-Fi dropping.
  const cuttable = ((url: string, init: RequestInit) => {
    urls.push(url);
    const ac = new AbortController();
    cuts.push(ac);
    return fetch(url, { ...init, signal: AbortSignal.any([ac.signal, ...(init.signal ? [init.signal] : [])]) });
  }) as unknown as typeof fetch;
  const w = watch({ url: NTFY, topics: [topic], sinceMs: 0 }, join(dir, 'cache'), { fetch: cuttable, backoffMs: () => 1500 });
  t.after(w.stop);
  await until(() => w.last()?.state === 'live', 'live');
  const a = await publish(topic, 'before the cut');
  await until(() => w.last()?.messages.length === 1, 'the first message');
  cuts.at(-1)!.abort();
  await until(() => w.last()?.state === 'retrying', 'retrying');
  const b = await publish(topic, 'while away', { Priority: '5' });
  await until(() => w.last()?.state === 'live', 'live again');
  const d = await until(() => (w.last()?.messages.length === 2 ? w.last() : undefined), 'the missed message');
  assert.equal(urls.at(-1), `${NTFY}/${topic}/json?since=${a.id}`);
  assert.deepEqual(d.messages.map((m) => m.id), [b.id, a.id]);
  // And nothing twice afterwards either.
  await publish(topic, 'after');
  await until(() => w.last()?.messages.length === 3, 'the third');
});

test('ntfy: a restart shows the cached messages at once and resumes from the last id', { skip: !NTFY }, async (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const topic = `it-${run}-restart`;
  const cache = join(dir, 'cache');
  const w = watch({ url: NTFY, topics: [topic], sinceMs: 0 }, cache);
  await until(() => w.last()?.state === 'live', 'live');
  const a = await publish(topic, 'one');
  await until(() => w.last()?.messages.length === 1, 'one');
  await new Promise((r) => setTimeout(r, 100));
  w.stop();
  await new Promise((r) => setTimeout(r, 100));
  const b = await publish(topic, 'two, while Kiosko was restarting');
  const urls: string[] = [];
  const recording = ((url: string, init: RequestInit) => (urls.push(url), fetch(url, init))) as unknown as typeof fetch;
  const w2 = watch({ url: NTFY, topics: [topic], sinceMs: 0 }, cache, { fetch: recording });
  t.after(w2.stop);
  const first = await until(() => w2.seen.find((d) => d.messages.length), 'the cached one');
  assert.ok(first.messages.some((m) => m.id === a.id));
  assert.equal(urls[0], `${NTFY}/${topic}/json?since=${a.id}`);
  const d = await until(() => (w2.last()?.messages.length === 2 ? w2.last() : undefined), 'the missed one');
  assert.deepEqual(d.messages.map((m) => m.id), [b.id, a.id]);
});

test('ntfy: an update by sequence id replaces the message, a deletion removes it', { skip: !NTFY }, async (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const topic = `it-${run}-seq`;
  const w = watch({ url: NTFY, topics: [topic], sinceMs: 0 }, join(dir, 'cache'));
  t.after(w.stop);
  await until(() => w.last()?.state === 'live', 'live');
  await publish(topic, 'Job running', { 'X-Sequence-ID': 'job-1' });
  await until(() => w.last()?.messages[0]?.body === 'Job running', 'running');
  await publish(topic, 'Job done', { 'X-Sequence-ID': 'job-1' });
  await until(() => w.last()?.messages.length === 1 && w.last()?.messages[0]?.body === 'Job done', 'done, replacing it');
  const res = await fetch(`${NTFY}/${topic}/job-1`, { method: 'DELETE' });
  assert.ok(res.ok);
  await until(() => w.last()?.messages.length === 0, 'deleted');
});

test('ntfy: a protected topic with a token, or a user and password; a wrong password is refused', { skip: !NTFY || !NTFY_TOKEN }, async (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const topic = `private-${run}`;
  const auth = { Authorization: `Bearer ${NTFY_TOKEN}` };
  const withToken = watch({ url: NTFY, topics: [topic], token: NTFY_TOKEN, sinceMs: 0 }, join(dir, 'a'));
  t.after(withToken.stop);
  await until(() => withToken.last()?.state === 'live', 'live with the token');
  await publish(topic, 'secret', auth);
  await until(() => withToken.last()?.messages[0]?.body === 'secret', 'the protected message');
  const withPassword = watch({ url: NTFY, topics: [topic], user: NTFY_USER, password: NTFY_PASSWORD, sinceMs: 3_600_000 }, join(dir, 'b'));
  t.after(withPassword.stop);
  await until(() => withPassword.last()?.messages[0]?.body === 'secret', 'with user and password');
  const wrong = watch({ url: NTFY, topics: [topic], user: NTFY_USER, password: 'wrong', sinceMs: 0 }, join(dir, 'c'));
  t.after(wrong.stop);
  const d = await until(() => (wrong.last()?.state === 'auth' ? wrong.last() : undefined), 'refused');
  assert.match(d.error ?? '', /401/);
  const anonymous = watch({ url: NTFY, topics: [topic], sinceMs: 0 }, join(dir, 'd'));
  t.after(anonymous.stop);
  assert.match((await until(() => (anonymous.last()?.state === 'auth' ? anonymous.last() : undefined), 'forbidden')).error ?? '', /403/);
});

test('Gotify: messages over the WebSocket, with their application and priority', { skip: !GOTIFY }, async (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const admin = { Authorization: `Basic ${Buffer.from(GOTIFY_ADMIN).toString('base64')}`, 'content-type': 'application/json' };
  const app = (await (await fetch(`${GOTIFY}/application`, { method: 'POST', headers: admin, body: JSON.stringify({ name: `nas-${run}` }) })).json()) as { token: string };
  const client = (await (await fetch(`${GOTIFY}/client`, { method: 'POST', headers: admin, body: JSON.stringify({ name: `kiosko-${run}` }) })).json()) as { token: string };
  const w = watch({ provider: 'gotify', url: GOTIFY, token: client.token }, join(dir, 'cache'));
  t.after(w.stop);
  await until(() => w.last()?.state === 'live', 'live');
  const send = (m: Record<string, unknown>) => fetch(`${GOTIFY}/message?token=${app.token}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m) });
  await send({ title: 'Disk', message: '**92%** used', priority: 8, extras: { 'client::display': { contentType: 'text/markdown' } } });
  await send({ title: 'NAS down', message: 'No answer', priority: 10 });
  // The client reads every application of its user: only this run's.
  const mine = () => w.last()?.messages.filter((m) => m.topic === `nas-${run}`) ?? [];
  await until(() => mine().length === 2, 'two messages');
  assert.deepEqual(mine().map((m) => [m.priority, m.title, m.body]), [[5, 'NAS down', 'No answer'], [4, 'Disk', '92% used']]);
  const bad = watch({ provider: 'gotify', url: GOTIFY, token: 'Cwrong' }, join(dir, 'bad'));
  t.after(bad.stop);
  await until(() => bad.last()?.state === 'auth', 'refused');
});
