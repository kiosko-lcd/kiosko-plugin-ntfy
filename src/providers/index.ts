/** Every provider, by id: a new server kind is a module next to these, listed here. */
import { gotify } from './gotify.ts';
import { ntfy } from './ntfy.ts';
import type { NotifyProvider } from './provider.ts';

export const PROVIDERS: Record<'ntfy' | 'gotify', NotifyProvider> = { ntfy, gotify };
export const PROVIDER_IDS = Object.keys(PROVIDERS) as (keyof typeof PROVIDERS)[];

export const providerOf = (id: string): NotifyProvider => PROVIDERS[id as keyof typeof PROVIDERS] ?? ntfy;

export * from './provider.ts';
export { gotify, gotifyPriority, gotifyToMessage, wsUrl, type GotifyMessage } from './gotify.ts';
export { authHeaders, LineSplitter, ntfy, ntfyEvent, parseLines, pollOnce, subscribeUrl, TOPIC_RE, validTopics, type NtfyEvent } from './ntfy.ts';
