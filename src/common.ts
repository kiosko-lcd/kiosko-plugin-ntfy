/** What the widgets share: their source, the options every one has, the messages they show, colours and drawing helpers. */
import { filterPatterns, matchFilter, t, type Graphics, type Redraw, type RenderContext } from '@kiosko/sdk';
import { L } from './i18n.ts';
import { CONNECTING, fill, GOTIFY_HOW, NOT_SET_UP, NTFY_HOW, REFUSED, REFUSED_HOW, RETRYING, WAITING } from './labels.ts';
import type { Glyph } from './tags.ts';
import type { Message, NotifyData, Priority } from './types.ts';

export const SOURCE = 'ntfy/messages';
/** The smallest text drawn, in px of the box: readable on a panel across the desk. */
export const MIN_PX = 11;
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export type Ctx = RenderContext<any, any>;

export const dataOf = (sources: Record<string, unknown>): NotifyData | undefined => sources[SOURCE] as NotifyData | undefined;
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** The options every widget has: which topics, how far back, from which priority, and privacy of its own. */
export const commonOptions = () => ({
  topics: t.filter({
    label: L('Topics', 'Temas', 'Themen', '主题', '主題'),
    help: L(
      'Empty: every topic of the source (Gotify: every application). Names with * and !: alerts, backup-*, !test.',
      'Vacío: todos los temas de la fuente (Gotify: todas las aplicaciones). Nombres con * y !: alerts, backup-*, !test.',
      'Leer: alle Themen der Quelle (Gotify: alle Anwendungen). Namen mit * und !: alerts, backup-*, !test.',
      '留空 = 数据源的所有主题（Gotify：所有应用）。可用 * 和 !：alerts, backup-*, !test。',
      '留空 = 資料來源的所有主題（Gotify：所有應用程式）。可用 * 和 !：alerts, backup-*, !test。',
    ),
    choices: { source: SOURCE, list: 'topics' },
  }),
  maxAgeMs: t.duration({
    default: DAY,
    label: L('Show messages from the last', 'Mostrar mensajes de las últimas', 'Nachrichten zeigen aus den letzten', '显示最近多久的消息', '顯示最近多久的訊息'),
    help: L(
      'Older ones are left out, and with nothing newer the widget passes its turn to the others in its tile. 0: no limit.',
      'Los más antiguos no se muestran y, si no hay nada más reciente, el widget cede su turno a los demás de su recuadro. 0: sin límite.',
      'Ältere werden weggelassen, und ohne Neueres überlässt das Widget seinen Platz den anderen in seiner Kachel. 0: unbegrenzt.',
      '更早的消息不显示；没有更新的消息时，此小组件把轮播机会让给同一格中的其他小组件。0 = 不限。',
      '更早的訊息不顯示；沒有更新的訊息時，此小工具把輪播機會讓給同一格中的其他小工具。0 = 不限。',
    ),
  }),
  minPriority: t.integer({
    default: 1,
    min: 1,
    max: 5,
    label: L('From priority', 'Desde la prioridad', 'Ab Priorität', '最低优先级', '最低優先順序'),
    help: L('1 min, 2 low, 3 default, 4 high, 5 urgent.', '1 mínima, 2 baja, 3 normal, 4 alta, 5 urgente.', '1 minimal, 2 niedrig, 3 normal, 4 hoch, 5 dringend.', '1 最低，2 低，3 默认，4 高，5 紧急。', '1 最低，2 低，3 預設，4 高，5 緊急。'),
    advanced: true,
  }),
  hideBodies: t.boolean({
    default: false,
    label: L('Hide the text', 'Ocultar el texto', 'Text ausblenden', '隐藏正文', '隱藏內文'),
    help: L(
      'Only the title, the topic and the time, for a panel others can see. The source has the same switch for every widget and the alerts.',
      'Solo el título, el tema y la hora, para un panel que ven otros. La fuente tiene el mismo interruptor para todos los widgets y los avisos.',
      'Nur Titel, Thema und Uhrzeit, für ein Panel, das andere sehen. Die Quelle hat denselben Schalter für alle Widgets und die Warnungen.',
      '只显示标题、主题和时间，适合别人也能看到的屏幕。数据源有同样的开关，作用于所有小组件和提醒。',
      '只顯示標題、主題和時間，適合別人也看得到的面板。資料來源有同樣的開關，作用於所有小工具和提醒。',
    ),
  }),
});

export interface CommonOptions {
  topics?: readonly string[] | string;
  maxAgeMs?: number;
  minPriority?: number;
  hideBodies?: boolean;
}

/** The messages a widget shows, newest first: its topics, recent enough, not expired, from its priority. */
export function shownMessages(data: NotifyData | undefined, o: CommonOptions, now: number): Message[] {
  if (!data) return [];
  const topics = filterPatterns(o.topics).length ? o.topics : undefined;
  const maxAge = o.maxAgeMs ?? DAY;
  const min = o.minPriority ?? 1;
  const out = data.messages.filter(
    (m) => (!m.expires || m.expires > now) && (maxAge <= 0 || now - m.time <= maxAge) && m.priority >= min && (!topics || matchFilter(m.topic, topics)),
  );
  if (!o.hideBodies) return out;
  return out.map((m) => (m.masked ? m : (({ body: _b, attachment: _a, actions: _x, ...rest }) => ({ ...rest, masked: 'body' as const }))(m)));
}

/** Repaint every minute while the newest is under two hours old ("5 min ago"), else every ten. */
export function agesRedraw(data: NotifyData | undefined, now: number): Redraw {
  const newest = data?.messages[0]?.time;
  return newest !== undefined && now - newest < 2 * HOUR ? 'minute' : { everyMs: 10 * 60_000 };
}

export function priorityColor(ctx: Pick<Ctx, 'theme'>, p: Priority): string {
  const c = ctx.theme.colors;
  return p >= 5 ? c.alert : p === 4 ? c.warn : p === 3 ? c.accent : c.inkFaint;
}

const GLYPH_COLOR: Record<Glyph, 'warn' | 'ok' | 'alert' | 'info'> = { warn: 'warn', ok: 'ok', bad: 'alert', alarm: 'alert', info: 'info' };

/** A small state icon for an emoji tag (fonts have no emoji): `size` square, its top left at x, y. */
export function drawGlyph(g: Graphics, ctx: Pick<Ctx, 'theme'>, kind: Glyph, x: number, y: number, size: number): void {
  const c = ctx.theme.colors;
  const color = c[GLYPH_COLOR[kind]];
  const r = size / 2;
  const cx = x + r, cy = y + r;
  g.save();
  g.fillStyle = color;
  g.strokeStyle = c.bg;
  g.lineWidth = Math.max(1.5, size * 0.14);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  if (kind === 'warn') {
    g.moveTo(cx, y + size * 0.06);
    g.lineTo(x + size, y + size * 0.94);
    g.lineTo(x, y + size * 0.94);
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(cx, y + size * 0.4);
    g.lineTo(cx, y + size * 0.62);
    g.moveTo(cx, y + size * 0.78);
    g.lineTo(cx, y + size * 0.79);
    g.stroke();
  } else if (kind === 'alarm') {
    // A rotating light: a dome on its base, and its rays.
    g.moveTo(x + size * 0.24, y + size * 0.74);
    g.lineTo(x + size * 0.24, y + size * 0.56);
    g.arc(cx, y + size * 0.56, size * 0.26, Math.PI, 0);
    g.lineTo(x + size * 0.76, y + size * 0.74);
    g.closePath();
    g.fill();
    g.fillRect(x + size * 0.1, y + size * 0.78, size * 0.8, size * 0.18);
    g.strokeStyle = color;
    g.lineWidth = Math.max(1.5, size * 0.1);
    g.beginPath();
    g.moveTo(cx, y + size * 0.02);
    g.lineTo(cx, y + size * 0.16);
    g.moveTo(x + size * 0.1, y + size * 0.2);
    g.lineTo(x + size * 0.2, y + size * 0.3);
    g.moveTo(x + size * 0.9, y + size * 0.2);
    g.lineTo(x + size * 0.8, y + size * 0.3);
    g.stroke();
  } else {
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    if (kind === 'ok') {
      g.moveTo(x + size * 0.28, cy + size * 0.02);
      g.lineTo(x + size * 0.44, y + size * 0.68);
      g.lineTo(x + size * 0.72, y + size * 0.34);
    } else if (kind === 'bad') {
      g.moveTo(x + size * 0.33, y + size * 0.33);
      g.lineTo(x + size * 0.67, y + size * 0.67);
      g.moveTo(x + size * 0.67, y + size * 0.33);
      g.lineTo(x + size * 0.33, y + size * 0.67);
    } else {
      g.moveTo(cx, y + size * 0.45);
      g.lineTo(cx, y + size * 0.72);
      g.moveTo(cx, y + size * 0.28);
      g.lineTo(cx, y + size * 0.29);
    }
    g.stroke();
  }
  g.restore();
}

/** Paints inside the box only, whatever happens. */
export function clipped(g: Graphics, ctx: Ctx, paint: () => void): void {
  const { box } = ctx;
  g.save();
  g.beginPath();
  g.rect(box.x, box.y, box.w, box.h);
  g.clip();
  try {
    paint();
  } finally {
    g.restore();
  }
}

/** A message in the middle of the box: one or two lines, and a smaller one under it. */
export function drawMessage(g: Graphics, ctx: Ctx, text: string, sub?: string): void {
  const { box, kit, theme } = ctx;
  const c = theme.colors;
  const size = clamp(Math.round(Math.min(box.h * 0.3, box.w / 12)), MIN_PX, 26);
  const subSize = clamp(Math.round(size * 0.66), MIN_PX, 18);
  const font = { size, family: theme.fonts.sans, color: c.inkDim };
  const f2 = { size: subSize, family: theme.fonts.sans, color: c.inkFaint };
  const lines = kit.wrapLines(g, text, box.w, box.h >= size * 3 ? 2 : 1, font);
  const subLines = sub ? kit.wrapLines(g, sub, box.w, 2, f2) : [];
  let keep = subLines.length;
  const h = (n: number) => lines.length * size * 1.25 + (n ? subSize * 0.5 + n * subSize * 1.25 : 0);
  while (keep > 0 && h(keep) > box.h) keep--;
  let y = box.y + (box.h - h(keep)) / 2;
  for (const l of lines) {
    y += size * 1.25;
    kit.drawTracked(g, l, box.x, y - size * 0.3, font);
  }
  y += subSize * 0.5;
  for (const l of subLines.slice(0, keep)) {
    y += subSize * 1.25;
    kit.drawTracked(g, l, box.x, y - subSize * 0.3, f2);
  }
}

/**
 * What to paint instead of messages, when there are none to paint: not set
 * up, refused, connecting. Returns false when the widget should paint
 * (it has messages, or its own empty message).
 */
export function drawState(g: Graphics, ctx: Ctx, data: NotifyData | undefined): boolean {
  if (!data) {
    drawMessage(g, ctx, ctx.t(WAITING));
    return true;
  }
  if (data.state === 'unconfigured') {
    drawMessage(g, ctx, ctx.t(NOT_SET_UP), ctx.t(data.provider === 'gotify' ? GOTIFY_HOW : NTFY_HOW));
    return true;
  }
  if (data.messages.length) return false;
  if (data.state === 'auth') {
    drawMessage(g, ctx, fill(ctx.t(REFUSED), { server: data.server }), ctx.t(REFUSED_HOW));
    return true;
  }
  if (data.state === 'connecting') {
    drawMessage(g, ctx, fill(ctx.t(CONNECTING), { server: data.server }));
    return true;
  }
  if (data.state === 'retrying') {
    drawMessage(g, ctx, fill(ctx.t(RETRYING), { server: data.server }), data.error);
    return true;
  }
  return false;
}

/** "24 h", "24 Std.", "24 小时" for whole hours up to two days; else Kiosko's length of time. */
export function spanText(ctx: Pick<Ctx, 'fmt' | 'pickLanguage'>, ms: number): string {
  const h = ms / HOUR;
  if (Number.isInteger(h) && h >= 1 && h <= 48) {
    const unit = { en: 'h', es: 'h', de: 'Std.', 'zh-Hans': '小时', 'zh-Hant': '小時' }[ctx.pickLanguage(['en', 'es', 'de', 'zh-Hans', 'zh-Hant'])] ?? 'h';
    return `${h} ${unit}`;
  }
  return ctx.fmt.duration(ms, { compact: true });
}

/** Joins parts with " · " as far as they fit in `w`. */
export function fitParts(g: Graphics, ctx: Ctx, parts: string[], w: number, font: { size: number; family: string }): string {
  const { kit } = ctx;
  let out = '';
  for (const p of parts) {
    const next = out ? `${out} · ${p}` : p;
    if (kit.measureTracked(g, next, font) > w) return out || kit.truncate(g, p, w, font);
    out = next;
  }
  return out;
}
