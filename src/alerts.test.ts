/**
 * Alerts from messages: urgent is critical, high a warning, as the options
 * say; ids are the messages' ids (stable, so "Seen" and snooze hold); topics
 * and quiet hours; read, old and expired messages don't alert; and privacy
 * reaches the alert's text.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceAlerts } from '@kiosko/sdk/testing';
import { inQuietHours } from './quiet.ts';
import { mask } from './privacy.ts';
import { messageAlerts, type AlertOptions } from './alerts.ts';
import { messagesSource } from './source.ts';
import type { Message, NotifyData } from './types.ts';

const NOW = new Date(2026, 10, 29, 14, 0).getTime();
const MIN = 60_000;
const DEFAULTS: AlertOptions = { priorityWarn: 4, priorityAlert: 5, alertTopics: [], alertForMs: 30 * MIN, quietStart: '', quietEnd: '', quietLevel: 'critical' };
const msg = (id: string, priority: number, o: Partial<Message> = {}): Message => ({ id, key: id, time: NOW - 2 * MIN, topic: 'servers', priority: priority as Message['priority'], tags: [], title: `Title ${id}`, body: `Body ${id}`, ...o });
const data = (...messages: Message[]): NotifyData => ({ provider: 'ntfy', server: 'ntfy.sh', state: 'live', topics: ['servers'], messages });

test('urgent is critical, high a warning, the rest nothing; the id is the message\'s', () => {
  const a = messageAlerts(data(msg('u1', 5, { tags: ['rotating_light'] }), msg('h1', 4, { tags: ['warning', 'floppy_disk'] }), msg('d1', 3), msg('l1', 1)), DEFAULTS, NOW);
  assert.deepEqual(a.map((x) => [x.id, x.level, x.icon]), [['u1', 'critical', 'siren'], ['h1', 'warn', 'triangle-alert']]);
  assert.deepEqual([a[0]!.title, a[0]!.text, a[0]!.source, a[0]!.expiresAt], ['Title u1', 'Body u1', 'servers', NOW - 2 * MIN + 30 * MIN]);
  // Asked again (every few seconds), the same ids: Kiosko's "Seen" and snooze keep holding.
  assert.deepEqual(messageAlerts(data(msg('u1', 5), msg('h1', 4)), DEFAULTS, NOW + 5000).map((x) => x.id), ['u1', 'h1']);
});

test('the priorities that alert are options; 0 turns a level off', () => {
  const d = data(msg('a', 5), msg('b', 4), msg('c', 3));
  assert.deepEqual(messageAlerts(d, { ...DEFAULTS, priorityWarn: 3, priorityAlert: 4 }, NOW).map((x) => [x.id, x.level]), [['a', 'critical'], ['b', 'critical'], ['c', 'warn']]);
  assert.deepEqual(messageAlerts(d, { ...DEFAULTS, priorityWarn: 0 }, NOW).map((x) => x.id), ['a']);
  assert.deepEqual(messageAlerts(d, { ...DEFAULTS, priorityWarn: 0, priorityAlert: 0 }, NOW), []);
});

test('only the topics that alert', () => {
  const d = data(msg('a', 5, { topic: 'door' }), msg('b', 5, { topic: 'test-ci' }), msg('c', 5, { topic: 'servers' }));
  assert.deepEqual(messageAlerts(d, { ...DEFAULTS, alertTopics: ['door', 'servers'] }, NOW).map((x) => x.id), ['a', 'c']);
  assert.deepEqual(messageAlerts(d, { ...DEFAULTS, alertTopics: ['!test-*'] }, NOW).map((x) => x.id), ['a', 'c']);
});

test('not once read, nor after alertForMs, nor past the message\'s own expiry; 0 lasts until seen', () => {
  const d = data(msg('read', 5, { read: true }), msg('old', 5, { time: NOW - 31 * MIN }), msg('exp', 5, { expires: NOW - 1 }), msg('ok', 5));
  assert.deepEqual(messageAlerts(d, DEFAULTS, NOW).map((x) => x.id), ['ok']);
  const forever = messageAlerts(data(msg('old', 5, { time: NOW - 5 * 60 * MIN, expires: NOW + 60 * MIN })), { ...DEFAULTS, alertForMs: 0 }, NOW);
  assert.deepEqual(forever.map((x) => [x.id, x.expiresAt]), [['old', NOW + 60 * MIN]]);
  // A message that expires before alertForMs ends the alert with it.
  assert.equal(messageAlerts(data(msg('soon', 4, { expires: NOW + MIN })), DEFAULTS, NOW)[0]!.expiresAt, NOW + MIN);
});

test('an update of a message (a new id with the same sequence) is a new alert', () => {
  const first = messageAlerts(data(msg('m1', 5, { key: 'job' })), DEFAULTS, NOW);
  const updated = messageAlerts(data(msg('m2', 5, { key: 'job' })), DEFAULTS, NOW);
  assert.notEqual(first[0]!.id, updated[0]!.id);
});

test('quiet hours: only critical ones, or none; across midnight', () => {
  const d = data(msg('u', 5), msg('h', 4));
  const night = new Date(2026, 10, 29, 23, 30).getTime();
  const quiet = { ...DEFAULTS, quietStart: '22:00', quietEnd: '07:00' };
  const at = (t: number) => d.messages.map((m) => ({ ...m, time: t - MIN }));
  assert.deepEqual(messageAlerts({ ...d, messages: at(night) }, quiet, night).map((x) => x.id), ['u']);
  assert.deepEqual(messageAlerts({ ...d, messages: at(night) }, { ...quiet, quietLevel: 'none' }, night), []);
  assert.deepEqual(messageAlerts(d, quiet, NOW).map((x) => x.id), ['u', 'h']);
  assert.equal(inQuietHours('22:00', '07:00', new Date(2026, 10, 29, 6, 59).getTime()), true);
  assert.equal(inQuietHours('22:00', '07:00', new Date(2026, 10, 29, 7, 0).getTime()), false);
  assert.equal(inQuietHours('13:00', '15:00', NOW), true);
  assert.equal(inQuietHours('', '07:00', NOW), false);
  assert.equal(inQuietHours('25:00', '07:00', NOW), false);
  assert.equal(inQuietHours('09:00', '09:00', NOW), false);
});

test('privacy reaches the alert: no text with hidden bodies, not even the title on a private topic', () => {
  const hidden = mask(msg('a', 5), { hideBodies: true, privateTopics: [] });
  const priv = mask(msg('b', 5, { topic: 'bank' }), { hideBodies: false, privateTopics: ['bank'] });
  const [a, b] = messageAlerts(data(hidden, priv), DEFAULTS, NOW);
  assert.deepEqual([a!.title, a!.text], ['Title a', undefined]);
  assert.equal((b!.title as Record<string, string>).en, 'New message');
  assert.equal(b!.text, undefined);
  assert.equal(b!.source, 'bank');
});

test('the source asks the same, with its options and their defaults', () => {
  const alerts = sourceAlerts(messagesSource, { now: NOW, data: data(msg('u', 5), msg('h', 4)), options: { priorityWarn: 0 } });
  assert.deepEqual(alerts.map((x) => x.id), ['u']);
  // The demo: the picture from the garden (high, 2 min ago) and the NAS down (urgent, 26 min ago); the disk (high, 8 h ago) is over.
  assert.deepEqual(sourceAlerts(messagesSource, { now: NOW }).map((x) => x.level), ['warn', 'critical']);
});
