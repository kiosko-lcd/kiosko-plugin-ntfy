/**
 * `ntfy/latest`: the newest message, big. A bar in its priority's colour,
 * the topic and how long ago, the title, as much of the text as fits, its
 * tags, buttons and attachment in small print, and a picture attachment as
 * a thumbnail beside it (above it in a tall tile). In a thin strip, one
 * line.
 */
import { readFile } from 'node:fs/promises';
import { defineWidget, t, type FetchContext, type Graphics } from '@kiosko/sdk';
import {
  agesRedraw,
  clamp,
  clipped,
  commonOptions,
  dataOf,
  drawGlyph,
  drawMessage,
  drawState,
  fitParts,
  MIN_PX,
  priorityColor,
  shownMessages,
  SOURCE,
  spanText,
  type CommonOptions,
  type Ctx,
} from './common.ts';
import { demoData, demoPicture } from './demo.ts';
import { L } from './i18n.ts';
import { FILE, fill, HIDDEN, IMAGE, NEW_MESSAGE, NOTHING, NOTHING_SINCE, OFFLINE, PRIORITY_NAMES } from './labels.ts';
import { glyphsOf, tagWords } from './tags.ts';
import { imageType } from './thumbs.ts';
import { oneLine } from './text.ts';
import type { Message, NotifyData } from './types.ts';

/** A decoded picture (an Image from `loadImage`, or a canvas in the demo). */
type Picture = { width: number; height: number };
export interface LatestData {
  thumb?: { id: string; image: Picture };
}

const options = t.object({
  ...commonOptions(),
  showPicture: t.boolean({
    default: true,
    label: L('Show pictures', 'Mostrar imágenes', 'Bilder zeigen', '显示图片', '顯示圖片'),
    help: L('A picture attachment as a thumbnail beside the text.', 'Una imagen adjunta, en miniatura junto al texto.', 'Ein Bildanhang als Vorschaubild neben dem Text.', '图片附件以缩略图显示在文字旁边。', '圖片附件以縮圖顯示在文字旁邊。'),
  }),
});

// Decoded pictures, by file: decoding is in `fetch`, painting in `render`.
const decoded = new Map<string, { id: string; image: Picture }>();
let last: LatestData = {};

async function fetchThumb(ctx: FetchContext<CommonOptions & { showPicture?: boolean }>): Promise<LatestData> {
  const m = shownMessages(dataOf(ctx.sources), ctx.options, ctx.now)[0];
  const file = m?.attachment?.file;
  if (!m || !file || ctx.options.showPicture === false) return last.thumb ? (last = {}) : last;
  let hit = decoded.get(file);
  if (!hit) {
    try {
      hit = { id: m.id, image: (await ctx.canvas.loadImage(await readFile(file))) as Picture };
    } catch {
      return last;
    }
    decoded.clear();
    decoded.set(file, hit);
  }
  // The same object while nothing changed: Kiosko repaints only for new data.
  return last.thumb === hit ? last : (last = { thumb: hit });
}

const metaOf = (ctx: Ctx, m: Message, data: NotifyData): string[] => {
  const parts = [m.topic, ctx.fmt.ago(m.time)];
  if (data.state === 'retrying' || data.state === 'auth') parts.push(ctx.t(OFFLINE));
  return parts;
};

/** Tags as words, button labels and the attachment, for the small print. */
function smallPrint(ctx: Ctx, m: Message, pictureShown: boolean): string[] {
  const out = tagWords(m.tags);
  if (m.attachment && !pictureShown) out.push(fill(ctx.t(imageType(m.attachment) ? IMAGE : FILE), { name: m.attachment.name }));
  if (m.actions?.length) out.push(...m.actions.map((a) => `[${a}]`));
  return out;
}

/** Draws a picture filling (cropping) a rectangle, with rounded corners. */
function drawCover(g: Graphics, image: Picture, x: number, y: number, w: number, h: number, r: number): void {
  const s = Math.max(w / image.width, h / image.height);
  const sw = w / s, sh = h / s;
  g.save();
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.clip();
  g.drawImage(image as never, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, x, y, w, h);
  g.restore();
}

function titleOf(ctx: Ctx, m: Message): string {
  if (m.masked === 'all') return ctx.t(NEW_MESSAGE);
  return oneLine(m.title || m.body || ctx.t(NEW_MESSAGE));
}

function bodyOf(ctx: Ctx, m: Message): { text: string; hidden: boolean } | null {
  if (m.masked) return { text: ctx.t(HIDDEN), hidden: true };
  if (!m.title || !m.body) return null;
  return { text: m.body, hidden: false };
}

function thin(g: Graphics, ctx: Ctx, m: Message): void {
  const { box, kit, theme } = ctx;
  const c = theme.colors;
  const size = clamp(Math.round(box.h * 0.42), MIN_PX, 22);
  const base = box.y + box.h / 2 + size * 0.36;
  const barW = clamp(Math.round(size * 0.22), 3, 5);
  const barH = Math.min(box.h, size * 1.3);
  g.fillStyle = priorityColor(ctx, m.priority);
  g.fillRect(box.x, box.y + (box.h - barH) / 2, barW, barH);
  let x = box.x + barW + Math.round(size * 0.4);
  const right = box.x + box.w;
  const fs = { size: clamp(Math.round(size * 0.78), MIN_PX, 18), family: theme.fonts.sans, color: c.inkDim };
  // How long ago, on the right, when there is room for it and some title.
  const age = ctx.fmt.ago(m.time, { suffix: false });
  const ageW = kit.measureTracked(g, age, fs);
  let end = right;
  if (right - x > ageW + size * 5) {
    kit.drawTracked(g, age, right, base, { ...fs, align: 'right' });
    end = right - ageW - size * 0.6;
  }
  const glyph = glyphsOf(m.tags, 1)[0];
  if (glyph && end - x > size * 6) {
    drawGlyph(g, ctx, glyph, x, base - size * 0.86, size * 0.92);
    x += size * 1.2;
  }
  const fTitle = { size, family: theme.fonts.sansBold, color: m.read ? c.inkDim : c.ink };
  const title = titleOf(ctx, m);
  const shown = kit.truncate(g, title, Math.max(0, end - x), fTitle);
  const tw = kit.drawTracked(g, shown, x, base, fTitle);
  const body = bodyOf(ctx, m);
  const rest = end - x - tw - size * 0.6;
  if (body && shown === title && rest > size * 3) {
    kit.drawTracked(g, kit.truncate(g, oneLine(body.text), rest, fs), x + tw + size * 0.6, base, body.hidden ? { ...fs, color: c.inkFaint } : fs);
  }
}

function render(g: Graphics, ctx: Ctx): void {
  const data = dataOf(ctx.sources);
  if (drawState(g, ctx, data)) return;
  const o = ctx.options as CommonOptions & { showPicture?: boolean };
  const m = shownMessages(data, o, ctx.now)[0];
  if (!m) return drawMessage(g, ctx, ctx.t(NOTHING), (o.maxAgeMs ?? 0) > 0 ? fill(ctx.t(NOTHING_SINCE), { span: spanText(ctx, o.maxAgeMs!) }) : undefined);
  if (ctx.box.h < 56) return thin(g, ctx, m);
  const { box, kit, theme } = ctx;
  const c = theme.colors;
  const barW = clamp(Math.round(Math.min(box.w, box.h) * 0.025), 3, 6);
  const gap = clamp(Math.round(barW * 2.2), 8, 14);
  g.fillStyle = priorityColor(ctx, m.priority);
  g.fillRect(box.x, box.y, barW, box.h);
  let cx = box.x + barW + gap;
  let cy = box.y;
  let cw = box.x + box.w - cx;
  let ch = box.h;

  // The picture: beside the text, or above it in a tall tile.
  const thumb = (ctx.data as LatestData | undefined)?.thumb;
  const image = o.showPicture !== false && thumb && thumb.id === m.id && !m.masked ? thumb.image : undefined;
  if (image) {
    const tall = box.h > box.w * 1.1;
    const radius = clamp(Math.round(box.h * 0.03), 3, 10);
    if (tall && ch >= 180) {
      const th = Math.round(Math.min(ch * 0.4, cw / (image.width / image.height)));
      drawCover(g, image, cx, cy, cw, th, radius);
      cy += th + gap;
      ch -= th + gap;
    } else if (!tall && cw >= 220 && ch >= 64) {
      const tw = Math.round(Math.min(cw * 0.4, ch * 1.6));
      drawCover(g, image, cx + cw - tw, cy, tw, ch, radius);
      cw -= tw + gap;
    }
  }

  const sm = clamp(Math.round(Math.min(box.h * 0.09, cw / 18)), MIN_PX, 20);
  let big = clamp(Math.round(Math.min(ch * 0.2, cw / 9)), 13, 46);
  const fMeta = { size: sm, family: theme.fonts.sans, color: c.inkDim };
  // The meta line: topic · 5 min ago, and the priority when it is high or urgent.
  const pr = m.priority >= 4 ? ctx.t(PRIORITY_NAMES[m.priority as 4 | 5]) : '';
  const prW = pr ? kit.measureTracked(g, pr, { ...fMeta, family: theme.fonts.sansBold }) : 0;
  let y = cy + sm;
  const metaRoom = cw - (pr ? prW + sm : 0);
  kit.drawTracked(g, fitParts(g, ctx, metaOf(ctx, m, data!), Math.max(metaRoom, sm), fMeta), cx, y, fMeta);
  if (pr && metaRoom > sm * 4) kit.drawTracked(g, pr, cx + cw, y, { ...fMeta, family: theme.fonts.sansBold, color: priorityColor(ctx, m.priority), align: 'right' });
  y += sm * 0.55;

  const extra = smallPrint(ctx, m, !!image);
  const body = bodyOf(ctx, m);
  const fs = clamp(Math.round(big * 0.6), MIN_PX, 26);
  const footH = extra.length && ch >= sm * 7 ? sm * 1.5 : 0;
  const left = cy + ch - footH - y;
  // Title: up to two lines (three when there is no text), shrinking a little for room.
  const glyphs = glyphsOf(m.tags, 2);
  const title = titleOf(ctx, m);
  const maxTitle = body ? 2 : 3;
  big = Math.min(big, Math.max(13, Math.floor(left / 1.25)));
  const gW = glyphs.length ? glyphs.length * big * 1.1 : 0;
  const fTitle = { size: big, family: theme.fonts.sansBold, color: m.read ? c.inkDim : c.ink };
  let titleLines = Math.max(1, Math.min(maxTitle, Math.floor(left / (big * 1.22))));
  if (body && titleLines > 1 && left - titleLines * big * 1.22 < fs * 1.35) titleLines--;
  const tl = kit.wrapLines(g, title, cw - gW, titleLines, fTitle);
  for (let i = 0; i < tl.length; i++) {
    y += big * 1.2;
    if (i === 0) glyphs.forEach((gl, k) => drawGlyph(g, ctx, gl, cx + k * big * 1.1, y - big * 0.8, big * 0.86));
    kit.drawTracked(g, tl[i]!, cx + (i === 0 ? gW : 0), y - big * 0.2, fTitle);
  }
  // The text, as far as it goes.
  if (body) {
    const fBody = { size: fs, family: theme.fonts.sans, color: body.hidden ? c.inkFaint : c.inkDim };
    const room = cy + ch - footH - y - fs * 0.25;
    const n = Math.floor(room / (fs * 1.32));
    if (n >= 1) {
      y += fs * 0.25;
      for (const l of kit.wrapLines(g, body.text, cw, n, fBody)) {
        y += fs * 1.32;
        kit.drawTracked(g, l, cx, y - fs * 0.3, fBody);
      }
    }
  }
  if (footH) {
    const fFoot = { size: sm, family: theme.fonts.sans, color: c.inkFaint };
    kit.drawTracked(g, fitParts(g, ctx, extra, cw, fFoot), cx, cy + ch - sm * 0.35, fFoot);
  }
}

export const latest = defineWidget({
  id: 'latest',
  name: L('Latest notification', 'Última notificación', 'Neueste Benachrichtigung', '最新通知', '最新通知'),
  description: L(
    'The newest message, big: its title and text, the topic and how long ago, a bar in its priority\'s colour (amber high, red urgent), its tags, and a picture attachment as a thumbnail. One line in a thin strip.',
    'El mensaje más nuevo, en grande: su título y su texto, el tema y hace cuánto, una barra del color de su prioridad (ámbar alta, rojo urgente), sus etiquetas y una imagen adjunta en miniatura. Una línea en una franja fina.',
    'Die neueste Nachricht, groß: Titel und Text, Thema und wie lange her, ein Balken in der Farbe ihrer Priorität (gelb hoch, rot dringend), ihre Tags und ein Bildanhang als Vorschaubild. Eine Zeile in einem schmalen Streifen.',
    '以大字显示最新一条消息：标题和正文、主题和发送时间、表示优先级的色条（琥珀色为高，红色为紧急）、标签，以及图片附件的缩略图。窄条中显示为一行。',
    '以大字顯示最新一則訊息：標題和內文、主題和傳送時間、表示優先順序的色條（琥珀色為高，紅色為緊急）、標籤，以及圖片附件的縮圖。窄條中顯示為一行。',
  ),
  icon: 'bell',
  category: 'info',
  tags: ['ntfy', 'gotify', 'notifications', 'push'],
  size: { min: { w: 160, h: 36 }, preferred: { w: 480, h: 200 } },
  sources: [SOURCE],
  options,
  fetch: (ctx) => fetchThumb(ctx as never),
  intervalMs: 5000,
  redraw: ({ sources, now }) => agesRedraw(dataOf(sources), now),
  empty: ({ sources, options: o, now }) => {
    const d = dataOf(sources);
    return !!d && d.state !== 'unconfigured' && !shownMessages(d, o as CommonOptions, now).length;
  },
  render(g, ctx) {
    clipped(g, ctx, () => render(g, ctx));
  },
  demo: ({ now, locale }) => ({ sources: { [SOURCE]: demoData(now, locale) }, data: { thumb: { id: demoData(now, locale).messages[0]!.id, image: demoPicture() } } }),
});
