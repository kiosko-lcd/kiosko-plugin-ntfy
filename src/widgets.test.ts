/**
 * The widgets: at 8 sizes × 3 languages, in every state (the demo, an
 * urgent message with a long text, Chinese, privacy, nothing recent, not set
 * up, refused, reconnecting), without throwing, without painting outside
 * their box and without text under 11 px; what they say; and `empty`, so a
 * tile with nothing recent passes its turn.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import * as kit from '@loksly/lcd-canvas-kit';
import { THEMES, createBaseContext, defaultsOf, type WidgetDefinition } from '@kiosko/sdk';
import { renderWidget, widgetState } from '@kiosko/sdk/testing';
import { MIN_PX, SOURCE } from './common.ts';
import { demoData, demoPicture } from './demo.ts';
import { mask } from './privacy.ts';
import type { Message, NotifyData } from './types.ts';
import { counter, countsOf } from './widget-counter.ts';
import { latest } from './widget-latest.ts';
import { list } from './widget-list.ts';

const NOW = new Date(2026, 10, 29, 10, 42).getTime();
const MIN = 60_000;
const SIZES = [{ w: 172, h: 320 }, { w: 240, h: 70 }, { w: 320, h: 200 }, { w: 480, h: 240 }, { w: 800, h: 160 }, { w: 1920, h: 140 }, { w: 200, h: 36 }, { w: 320, h: 480 }];
const LOCALES = ['en', 'es', 'zh-Hant'];
const WIDGETS = [latest, list, counter] as WidgetDefinition<any, any>[];

const LONG = 'The nightly job on proxmox-02 failed after 3 retries: rsync exited with code 23 (partial transfer due to error) while copying /var/lib/vz/dump to the NAS; check the logs at https://logs.example.com/jobs/4711 before tomorrow night.';

function variants(): [string, NotifyData][] {
  const d = demoData(NOW, 'en');
  const urgent: NotifyData = { ...d, messages: [{ id: 'urg', key: 'urg', time: NOW - MIN, topic: 'proxmox-backups-nightly', priority: 5, tags: ['rotating_light', 'skull', 'backup', 'proxmox'], title: 'Backup FAILED on proxmox-02 (3 retries, rsync code 23)', body: LONG, actions: ['Open logs', 'Retry now', 'Silence'], attachment: { name: 'rsync-error-log-2026-11-29.txt', type: 'text/plain' } }, ...d.messages] };
  const chinese: NotifyData = { ...d, messages: [{ id: 'zh', key: 'zh', time: NOW - 3 * MIN, topic: '家庭服务器', priority: 4, tags: ['warning'], title: '备份失败：服务器 alpha 的每日备份在第三次重试后仍未完成', body: '请检查网络存储的剩余空间，并在今晚之前重新运行备份任务。日志位于 /var/log/backup.log。' }, ...demoData(NOW, 'zh-Hans').messages] };
  const hidden: NotifyData = { ...d, messages: d.messages.map((m, i) => mask(m, { hideBodies: i % 2 === 0, privateTopics: ['servers'] })) };
  const quiet: NotifyData = { ...d, messages: d.messages.map((m) => ({ ...m, time: m.time - 3 * 24 * 60 * MIN })) };
  const titleOnly: NotifyData = { ...d, messages: [{ id: 't', key: 't', time: NOW - MIN, topic: 'cron', priority: 3, tags: [], body: 'backup ok' }] };
  const unconfigured: NotifyData = { provider: 'ntfy', server: 'ntfy.sh', state: 'unconfigured', topics: [], messages: [] };
  const refused: NotifyData = { ...unconfigured, state: 'auth', server: 'ntfy.example.com', error: 'HTTP 401: unauthorized' };
  const retrying: NotifyData = { ...unconfigured, state: 'retrying', server: 'ntfy.example.com', error: 'ECONNREFUSED' };
  const gotify: NotifyData = { ...unconfigured, provider: 'gotify' };
  return [['demo', d], ['urgent', urgent], ['chinese', chinese], ['hidden', hidden], ['nothing recent', quiet], ['no title', titleOnly], ['unconfigured', unconfigured], ['refused', refused], ['retrying', retrying], ['gotify unconfigured', gotify]];
}


const latestData = { thumb: { id: demoData(NOW).messages[0]!.id, image: demoPicture() } };
const M = 16;

/**
 * Paints a widget the way Kiosko does, in a box with a margin around it:
 * every text drawn with its size, the pixels painted in the margin, and
 * what it threw. (Lighter than `renderWidget`, which counts every pixel:
 * this runs 720 times.)
 */
function paint(w: WidgetDefinition<any, any>, data: NotifyData, size: { w: number; h: number }, locale: string) {
  const texts: { text: string; size: number }[] = [];
  const spy = { ...kit, drawTracked: (g: never, text: string, x: number, y: number, o: { size: number }) => (texts.push({ text, size: o.size }), kit.drawTracked(g, text, x, y, o as never)) };
  const W = size.w + 2 * M, H = size.h + 2 * M;
  const g = createCanvas(W, H).getContext('2d');
  const theme = THEMES[0]!;
  let error: string | undefined;
  try {
    w.render(g as never, { ...createBaseContext({ now: NOW, locale }), options: w.options ? defaultsOf(w.options as never) : {}, data: w === latest ? latestData : undefined, sources: { [SOURCE]: data }, working: true, box: { x: M, y: M, w: size.w, h: size.h }, theme, fonts: theme.fonts, kit: spy, canvas: { createCanvas }, preview: false } as never);
  } catch (err) {
    error = String(err);
  }
  let outside = 0;
  for (const [x, y, sw, sh] of [[0, 0, W, M], [0, H - M, W, M], [0, M, M, size.h], [W - M, M, M, size.h]] as const) {
    const px = g.getImageData(x, y, sw, sh).data;
    for (let i = 3; i < px.length; i += 4) if (px[i]! > 24) outside++;
  }
  return { texts, outside, error };
}

test('every widget paints at 8 sizes × 3 languages, in every state: no throwing, nothing outside its box, no text under 11 px', () => {
  for (const w of WIDGETS)
    for (const [name, data] of variants())
      for (const size of SIZES)
        for (const locale of LOCALES) {
          const r = paint(w, data, size, locale);
          const where = `${w.id} ${name} ${size.w}x${size.h} ${locale}`;
          assert.equal(r.error, undefined, where);
          assert.equal(r.outside, 0, where);
          assert.ok(r.texts.length > 0, `${where} paints text`);
          assert.deepEqual(r.texts.filter((x) => x.size < MIN_PX), [], where);
        }
});

test('the same with the SDK\'s own check, at the preferred sizes', () => {
  for (const w of WIDGETS)
    for (const locale of LOCALES) {
      const r = renderWidget(w, { locale, now: NOW, ...(w === latest ? { data: latestData } : {}) });
      assert.equal(r.error, undefined, `${w.id} ${locale}`);
      assert.equal(r.outside, 0, `${w.id} ${locale}`);
    }
});

const v = Object.fromEntries(variants());
const texts = (w: WidgetDefinition<any, any>, data: NotifyData, o: { size?: { w: number; h: number }; locale?: string; options?: Record<string, unknown> } = {}) =>
  renderWidget(w, { size: o.size ?? { w: 480, h: 240 }, locale: o.locale ?? 'en', now: NOW, sources: { [SOURCE]: data }, ...(o.options ? { options: o.options } : {}) }).texts;

test('latest: the newest message with its topic, age, priority, title, text and small print', () => {
  const t = texts(latest, v.urgent!).join(' ');
  assert.match(t, /proxmox-backups-nightly · 1 min ago/);
  assert.match(t, /urgent/);
  // The long title is cut where the tile ends, which depends on the panel's font.
  assert.match(t, /Backup FAILED on proxmox-/);
  assert.match(t, /The nightly job on proxmox-02 failed/);
  // Emoji tags with an icon are drawn (not written); the rest as words or #tags, with the file and the buttons.
  assert.match(t, /#backup · #proxmox/);
  assert.doesNotMatch(t, /rotating|skull/);
  const es = texts(latest, demoData(NOW, 'es'), { locale: 'es' }).join(' ');
  assert.match(es, /home · hace 2 min/);
  assert.match(es, /alta/);
  assert.match(es, /Movimiento en el jardín/);
  // A 12-hour clock is the formatter's business; the thin strip is one line with the age.
  const thin = texts(latest, v.urgent!, { size: { w: 800, h: 36 } });
  assert.equal(thin.at(0), '1 min');
  assert.match(thin[1]!, /^Backup FAILED/);
});

test('latest: a message with only a text shows it as the title', () => {
  assert.ok(texts(latest, v['no title']!).includes('backup ok'));
});

test('privacy: hidden text says so, a private topic shows only "New message", the topic and the time', () => {
  const t = texts(list, v.hidden!, { size: { w: 480, h: 480 }, options: { layout: 'detailed' } });
  const all = t.join(' | ');
  assert.ok(!all.includes('Camera 2') && !all.includes('Uptime Kuma') && !all.includes('nas.local'), all);
  assert.ok(t.some((x) => x.includes('Text hidden')), all);
  assert.ok(t.includes('New message'), all);
  // The widget's own switch hides the text too.
  // Lines joined with a space: the title may wrap.
  const own = texts(latest, demoData(NOW), { options: { hideBodies: true } }).join(' ');
  assert.match(own, /Motion in the garden/);
  assert.doesNotMatch(own, /Camera 2/);
  assert.match(own, /Text hidden/);
});

test('list: a row each, "+N more" when they don\'t fit, topics filter and priority', () => {
  const t = texts(list, demoData(NOW), { size: { w: 320, h: 100 } });
  assert.ok(t.includes('Motion in the garden'), t.join(' | '));
  assert.ok(t.some((x) => /^\+\d+ more$/.test(x)), t.join(' | '));
  const only = texts(list, demoData(NOW), { options: { topics: ['servers'] } });
  assert.ok(only.includes('nas.local is down') && !only.includes('Motion in the garden'), only.join(' | '));
  const high = texts(list, demoData(NOW), { options: { minPriority: 4 } });
  assert.ok(!high.includes('Backup finished'), high.join(' | '));
  const zh = texts(list, v.chinese!, { locale: 'zh-Hant' }).join(' | ');
  assert.match(zh, /備份失敗|备份失败/);
  assert.match(zh, /3 分鐘/);
});

test('counter: today, unread or in the window, per topic; red or amber after urgent or high', () => {
  const d = demoData(NOW);
  const base = { topics: [], maxAgeMs: 24 * 60 * MIN, minPriority: 1, hideBodies: false, showTotal: false };
  assert.deepEqual(countsOf(d, { ...base, counting: 'today' }, NOW).map((c) => [c.topic, c.n, c.top]), [['home', 2, 4], ['servers', 2, 5], ['backups', 1, 3], ['github', 1, 3], ['phone', 1, 2]]);
  // The deploy was read (ntfy "clear").
  assert.equal(countsOf(d, { ...base, counting: 'unread' }, NOW).some((c) => c.topic === 'github'), false);
  assert.deepEqual(countsOf(d, { ...base, counting: 'recent', maxAgeMs: 60 * MIN }, NOW).map((c) => c.n), [1, 1]);
  const one = texts(counter, d, { size: { w: 200, h: 36 } });
  assert.deepEqual(one, ['7', 'today']);
  const big = texts(counter, d, { size: { w: 240, h: 240 }, locale: 'de' });
  assert.ok(big.includes('heute') && big.includes('servers'), big.join(' | '));
});

test('empty: nothing recent passes the turn; loading, not set up and the demo don\'t', () => {
  const st = (w: WidgetDefinition<any, any>, d: NotifyData | undefined, options: Record<string, unknown> = {}) => widgetState(w, 'empty', { now: NOW, sources: { [SOURCE]: d }, options, demo: false });
  for (const w of WIDGETS) {
    assert.equal(st(w, v.demo), false, `${w.id} demo`);
    assert.equal(st(w, undefined), false, `${w.id} loading`);
    assert.equal(st(w, v.unconfigured), false, `${w.id} not set up is worth seeing`);
    assert.equal(st(w, v['nothing recent']), true, `${w.id} nothing in 24 h`);
    assert.equal(st(w, v['nothing recent'], { maxAgeMs: 7 * 24 * 60 * MIN }), w === counter, `${w.id} a week back (the counter counts today)`);
    assert.equal(st(w, v.demo, { topics: ['nowhere'] }), true, `${w.id} other topics`);
    assert.equal(st(w, v.refused), true, `${w.id} refused and nothing kept`);
  }
  // Today's count is empty when nothing came today, whatever the window.
  assert.equal(st(counter, v['nothing recent'], { maxAgeMs: 7 * 24 * 60 * MIN, counting: 'today' }), true);
});

test('before anything comes: a waiting message; not set up: how to set it up', () => {
  for (const w of WIDGETS) {
    // What they say, not where the panel's font breaks their lines.
    assert.equal(renderWidget(w, { size: { w: 320, h: 200 }, locale: 'en', demo: false }).texts.join(' '), 'Waiting for notifications…');
    assert.equal(texts(w, v.unconfigured!).join(' '), 'Notifications not set up Add your ntfy topics in Settings → Data sources');
    const refused = texts(w, v.refused!);
    assert.equal(refused[0], 'ntfy.example.com refused the login');
    assert.equal(refused.join(' '), 'ntfy.example.com refused the login Check the token or the user and password in Settings → Data sources');
  }
});

test('the demo is a real day: urgent, high, read and a picture', () => {
  const m: Message[] = demoData(NOW).messages;
  assert.deepEqual(m.map((x) => x.priority), [4, 5, 3, 3, 3, 2, 4]);
  assert.equal(m.filter((x) => x.read).length, 1);
  assert.equal(m[0]!.attachment?.type, 'image/jpeg');
});
