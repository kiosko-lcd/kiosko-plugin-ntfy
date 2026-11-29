/**
 * Full-screen alerts from the messages: from `priorityAlert` (5, urgent, by
 * default) a critical one, from `priorityWarn` (4, high) a warning. Only on
 * the `alertTopics` (empty: all), for `alertForMs` after the message was sent
 * (and never past its own expiry), and not once it has been read
 * (`message_clear`) or deleted. During the quiet hours only critical ones,
 * or none. Each alert's id is the message's id: Kiosko's "Seen" and snooze
 * keep hiding it while it lasts, and an update of the message (a new id) is
 * a new alert.
 */
import { filterPatterns, matchFilter, type Alert, type Filter } from '@kiosko/sdk';
import { NEW_MESSAGE } from './labels.ts';
import { inQuietHours } from './quiet.ts';
import { alertIconOf } from './tags.ts';
import { oneLine } from './text.ts';
import type { Message, NotifyData } from './types.ts';

export interface AlertOptions {
  priorityWarn: number;
  priorityAlert: number;
  alertTopics: Filter;
  alertForMs: number;
  quietStart: string;
  quietEnd: string;
  quietLevel: 'critical' | 'none';
}

/** At most this many at once (the panel shows the highest and "+N"). */
const MAX_ALERTS = 5;

export function levelOf(m: Pick<Message, 'priority'>, o: Pick<AlertOptions, 'priorityWarn' | 'priorityAlert'>): 'critical' | 'warn' | null {
  if (o.priorityAlert > 0 && m.priority >= o.priorityAlert) return 'critical';
  if (o.priorityWarn > 0 && m.priority >= o.priorityWarn) return 'warn';
  return null;
}

const short = (s: string, n: number) => ([...s].length > n ? `${[...s].slice(0, n - 1).join('')}…` : s);

export function messageAlerts(data: NotifyData | undefined, o: AlertOptions, now: number): Alert[] {
  if (!data?.messages.length) return [];
  const quiet = inQuietHours(o.quietStart, o.quietEnd, now);
  if (quiet && o.quietLevel === 'none') return [];
  const topics = filterPatterns(o.alertTopics).length ? o.alertTopics : undefined;
  const out: Alert[] = [];
  for (const m of data.messages) {
    if (m.read) continue;
    const level = levelOf(m, o);
    if (!level || (quiet && level !== 'critical')) continue;
    if (topics && !matchFilter(m.topic, topics)) continue;
    let until = o.alertForMs > 0 ? m.time + o.alertForMs : m.expires;
    if (m.expires && until && m.expires < until) until = m.expires;
    if (until !== undefined && until <= now) continue;
    const body = m.body ? short(oneLine(m.body), 160) : undefined;
    const alert: Alert = {
      id: m.id,
      level,
      title: m.masked === 'all' ? NEW_MESSAGE : short(oneLine(m.title || body || m.topic), 80),
      source: short(m.topic, 16),
      icon: alertIconOf(m.tags) ?? (level === 'critical' ? 'siren' : 'bell-ring'),
    };
    if (m.title && body) alert.text = body;
    if (until !== undefined) alert.expiresAt = until;
    out.push(alert);
    if (out.length >= MAX_ALERTS) break;
  }
  return out;
}
