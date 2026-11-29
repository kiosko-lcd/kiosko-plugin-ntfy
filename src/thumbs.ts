/**
 * Picture attachments, for the thumbnail of «Latest»: downloaded by the
 * source (it has the credentials) into the RAM cache folder, never past
 * `maxBytes` (said by the server or counted while downloading), only
 * PNG, JPEG, GIF or WebP, only for the newest few messages, and never
 * once the server has deleted the file. Credentials go only to the
 * server itself, not to a picture hosted elsewhere. The widget decodes
 * the file in its `fetch`.
 */
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Attachment } from './types.ts';

export const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const EXT_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

/** The picture type of an attachment, from its MIME type or else its name; null for anything else. */
export function imageType(a: Attachment): string | null {
  if (a.type) return IMAGE_TYPES[a.type.toLowerCase()] ? a.type.toLowerCase() : null;
  const ext = a.name.split('.').pop()?.toLowerCase() ?? '';
  return EXT_TYPES[ext] ?? null;
}

/** Whether to download it: a picture, a URL, not too big, not expired. */
export function wantThumb(a: Attachment | undefined, maxBytes: number, now: number): a is Attachment & { url: string } {
  if (!a?.url || !/^https?:\/\//i.test(a.url) || maxBytes <= 0) return false;
  if (!imageType(a)) return false;
  if (a.size !== undefined && a.size > maxBytes) return false;
  if (a.expires && a.expires <= now) return false;
  return true;
}

const sameOrigin = (a: string, b: string) => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};

export const thumbDir = (cacheDir: string, profile?: string): string => join(cacheDir, profile ? `thumbs-${profile.replace(/[^\w.-]+/g, '_')}` : 'thumbs');

/**
 * Downloads one; resolves to its file, or null when it is not a picture,
 * too big, or the server said no. Never throws.
 */
export async function downloadThumb(
  id: string,
  a: Attachment & { url: string },
  o: { dir: string; maxBytes: number; server: string; headers: Record<string, string> },
  deps: { fetch: typeof fetch; signal: AbortSignal; agent: string },
): Promise<string | null> {
  try {
    const headers: Record<string, string> = { 'user-agent': deps.agent, ...(sameOrigin(a.url, o.server) ? o.headers : {}) };
    const res = await deps.fetch(a.url, { headers, signal: AbortSignal.any([deps.signal, AbortSignal.timeout(20_000)]) });
    if (!res.ok || !res.body) return null;
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const ext = IMAGE_TYPES[type] ?? IMAGE_TYPES[imageType(a) ?? ''];
    if (!ext || (type && !type.startsWith('image/') && type !== 'application/octet-stream')) return null;
    const length = Number(res.headers.get('content-length') ?? NaN);
    if (Number.isFinite(length) && length > o.maxBytes) return null;
    const chunks: Uint8Array[] = [];
    let n = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > o.maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    await mkdir(o.dir, { recursive: true });
    const file = join(o.dir, `${id.replace(/[^\w-]+/g, '_')}.${ext}`);
    await writeFile(file, Buffer.concat(chunks));
    return file;
  } catch {
    return null;
  }
}

/** Removes the pictures of messages no longer kept. */
export async function pruneThumbs(dir: string, keep: ReadonlySet<string>): Promise<void> {
  try {
    for (const f of await readdir(dir)) if (!keep.has(join(dir, f))) await rm(join(dir, f), { force: true });
  } catch {
    /* no folder yet */
  }
}
