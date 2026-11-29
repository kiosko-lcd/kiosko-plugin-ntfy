/**
 * Messages can be private (a bank's code, a doctor's reminder). Two
 * switches of the source hide them before anything else sees them, the
 * widgets, the full-screen alerts and the RAM cache alike:
 *
 * - `hideBodies`: only the title, the topic and the time; no text, picture,
 *   link or buttons.
 * - `privateTopics`: on these topics, not even the title: "New message",
 *   the topic and the time.
 */
import { filterPatterns, matchFilter, type Filter } from '@kiosko/sdk';
import type { Message } from './types.ts';

export interface PrivacyOptions {
  hideBodies: boolean;
  privateTopics: Filter;
}

export function mask(m: Message, o: PrivacyOptions): Message {
  const all = filterPatterns(o.privateTopics).length > 0 && matchFilter(m.topic, o.privateTopics);
  if (!all && !o.hideBodies) return m;
  const { body: _b, attachment: _a, actions: _x, click: _c, title, tags, ...rest } = m;
  return all ? { ...rest, tags: [], masked: 'all' } : { ...rest, ...(title ? { title } : {}), tags, masked: 'body' };
}
