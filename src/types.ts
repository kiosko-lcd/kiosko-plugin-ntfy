/** What the source gives the widgets: plain data, the same for ntfy and Gotify. */

/** ntfy's priorities: 1 min, 2 low, 3 default, 4 high, 5 urgent (max). Gotify's 0–10 are mapped onto them. */
export type Priority = 1 | 2 | 3 | 4 | 5;

export interface Attachment {
  name: string;
  /** MIME type, when the server said (`image/png`). */
  type?: string;
  /** Bytes, when the server said. */
  size?: number;
  url?: string;
  /** When the server deletes the file (epoch ms). */
  expires?: number;
  /** A picture the plugin downloaded for its thumbnail: the file in its RAM cache folder. */
  file?: string;
}

export interface Message {
  /** The message's own id on its server (ntfy's `id`, Gotify's number as text). Alerts are named after it. */
  id: string;
  /**
   * What updates and deletions refer to: ntfy's `sequence_id` (several
   * messages updating one notification), else the id.
   */
  key: string;
  /** When it was sent, epoch ms. */
  time: number;
  /** The ntfy topic, or the Gotify application's name. */
  topic: string;
  title?: string;
  /** The text (Markdown already turned into plain text). Missing when hidden for privacy. */
  body?: string;
  priority: Priority;
  /** ntfy tags, as sent: names that are emoji (`warning`, `white_check_mark`) and plain words. */
  tags: string[];
  /** Where tapping it would go. */
  click?: string;
  attachment?: Attachment;
  /** Labels of its action buttons ("Open camera"), shown as labels only. */
  actions?: string[];
  /** When the server forgets it (epoch ms): it is not shown after that. */
  expires?: number;
  /** Marked as read (ntfy `message_clear`). */
  read?: boolean;
  /** What privacy hid: `body` (title, topic and time shown) or `all` (only topic and time). */
  masked?: 'body' | 'all';
}

export type Provider = 'ntfy' | 'gotify';

/**
 * - `unconfigured`: no topic (ntfy) or no server and token (Gotify).
 * - `connecting`: before the first answer.
 * - `live`: a stream or WebSocket is open.
 * - `polling`: streaming didn't work; asked every few minutes.
 * - `retrying`: lost, the next try is at `retryAt`.
 * - `auth`: the server refused the credentials (no retry until they change).
 */
export type ConnState = 'unconfigured' | 'connecting' | 'live' | 'polling' | 'retrying' | 'auth';

export interface NotifyData {
  provider: Provider;
  /** The server, for the widgets' small print: `ntfy.sh`, `ntfy.example.com:8080`. */
  server: string;
  state: ConnState;
  /** Why it isn't live, in a few words (`HTTP 502`, `ECONNREFUSED`). */
  error?: string;
  retryAt?: number;
  /** The topics subscribed to (ntfy) or the applications seen (Gotify). */
  topics: string[];
  /** Newest first. */
  messages: Message[];
  /** When the source last heard from the server. */
  heardAt?: number;
}
