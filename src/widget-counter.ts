/**
 * `ntfy/counter`: how many messages per topic, for a tiny tile. Today's
 * (since midnight), the unread ones (not marked read with ntfy's "clear"),
 * or every one in the window. One number big when there is one topic or
 * the tile is small; a row per topic otherwise. A number is amber or red
 * when one of its messages was high or urgent.
 */
import { defineWidget, t, type Graphics } from '@kiosko/sdk';
import { agesRedraw, clamp, clipped, commonOptions, dataOf, drawMessage, drawState, MIN_PX, shownMessages, SOURCE, spanText, type CommonOptions, type Ctx } from './common.ts';
import { demoData } from './demo.ts';
import { L } from './i18n.ts';
import { fill, IN_SPAN, NOTHING, NOTHING_SINCE, TODAY, TOTAL, UNREAD } from './labels.ts';
import type { Message, NotifyData, Priority } from './types.ts';

const options = t.object({
  counting: t.enum(['today', 'unread', 'recent'] as const, {
    default: 'today',
    labels: {
      today: L('Today', 'Hoy', 'Heute', '今天', '今天'),
      unread: L('Unread', 'Sin leer', 'Ungelesen', '未读', '未讀'),
      recent: L('In the window', 'En la ventana', 'Im Zeitfenster', '时间范围内', '時間範圍內'),
    },
    label: L('Count', 'Contar', 'Zählen', '计数方式', '計數方式'),
    help: L(
      'Today: since midnight. Unread: not marked as read (ntfy) within the window below. In the window: every message in it.',
      'Hoy: desde medianoche. Sin leer: no marcados como leídos (ntfy) dentro de la ventana de abajo. En la ventana: todos los de ella.',
      'Heute: seit Mitternacht. Ungelesen: nicht als gelesen markiert (ntfy) im Zeitfenster unten. Im Zeitfenster: alle darin.',
      '今天：从午夜起。未读：下方时间范围内未标记为已读的消息（ntfy）。时间范围内：其中的所有消息。',
      '今天：從午夜起。未讀：下方時間範圍內未標記為已讀的訊息（ntfy）。時間範圍內：其中的所有訊息。',
    ),
  }),
  ...commonOptions(),
  showTotal: t.boolean({
    default: false,
    label: L('Show only the total', 'Mostrar solo el total', 'Nur die Summe zeigen', '只显示总数', '只顯示總數'),
    help: L('One number for every topic together, even in a big tile.', 'Un solo número con todos los temas juntos, aun en un recuadro grande.', 'Eine Zahl für alle Themen zusammen, auch in einer großen Kachel.', '所有主题合计为一个数字，即使格子很大。', '所有主題合計為一個數字，即使格子很大。'),
  }),
});

type Opts = CommonOptions & { counting: 'today' | 'unread' | 'recent'; showTotal: boolean };

export interface TopicCount {
  topic: string;
  n: number;
  /** The highest priority among them. */
  top: Priority;
}

/** The counts per topic, most first; topics with none left out. */
export function countsOf(data: NotifyData | undefined, o: Opts, now: number): TopicCount[] {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const keep = (m: Message) => (o.counting === 'today' ? m.time >= midnight.getTime() : o.counting === 'unread' ? !m.read : true);
  const opts = o.counting === 'today' ? { ...o, maxAgeMs: 0 } : o;
  const by = new Map<string, TopicCount>();
  for (const m of shownMessages(data, opts, now)) {
    if (!keep(m)) continue;
    const c = by.get(m.topic) ?? { topic: m.topic, n: 0, top: 1 as Priority };
    c.n++;
    if (m.priority > c.top) c.top = m.priority;
    by.set(m.topic, c);
  }
  return [...by.values()].sort((a, b) => b.n - a.n || a.topic.localeCompare(b.topic));
}

const ink = (ctx: Ctx, p: Priority) => (p >= 5 ? ctx.theme.colors.alert : p === 4 ? ctx.theme.colors.warn : ctx.theme.colors.ink);

function label(ctx: Ctx, o: Opts): string {
  if (o.counting === 'today') return ctx.t(TODAY);
  if (o.counting === 'unread') return ctx.t(UNREAD);
  return (o.maxAgeMs ?? 0) > 0 ? fill(ctx.t(IN_SPAN), { span: spanText(ctx, o.maxAgeMs!) }) : ctx.t(TOTAL);
}

/** One number, big, with what it counts beside or under it. */
function single(g: Graphics, ctx: Ctx, n: number, top: Priority, caption: string): void {
  const { box, kit, theme } = ctx;
  const c = theme.colors;
  const text = new Intl.NumberFormat(ctx.locale).format(n);
  const side = box.w > box.h * 2.2;
  const cap = { size: clamp(Math.round(Math.min(box.h * (side ? 0.32 : 0.16), box.w / 9)), MIN_PX, 24), family: theme.fonts.sans, color: c.inkDim };
  if (side) {
    const size = kit.fitSize(g, text, box.w * 0.45, { size: clamp(Math.round(box.h * 0.8), MIN_PX, 110), family: theme.fonts.sansBold }, MIN_PX);
    const base = box.y + box.h / 2 + size * 0.36;
    const w = kit.drawTracked(g, text, box.x, base, { size, family: theme.fonts.sansBold, color: ink(ctx, top) });
    const room = box.w - w - cap.size * 0.6;
    if (room > cap.size * 2) kit.drawTracked(g, kit.truncate(g, caption, room, cap), box.x + w + cap.size * 0.6, base, cap);
    return;
  }
  const capH = box.h >= cap.size * 4 ? cap.size * 1.5 : 0;
  const size = kit.fitSize(g, text, box.w, { size: clamp(Math.round((box.h - capH) * 0.78), MIN_PX, 140), family: theme.fonts.sansBold }, MIN_PX);
  const block = size * 0.95 + capH;
  const top0 = box.y + (box.h - block) / 2;
  kit.drawTracked(g, text, box.x + box.w / 2, top0 + size * 0.86, { size, family: theme.fonts.sansBold, color: ink(ctx, top), align: 'center' });
  if (capH) kit.drawTracked(g, kit.truncate(g, caption, box.w, cap), box.x + box.w / 2, top0 + size * 0.95 + cap.size * 1.2, { ...cap, align: 'center' });
}

/** A row per topic: the name on the left, its number on the right. */
function rows(g: Graphics, ctx: Ctx, counts: TopicCount[], caption: string): void {
  const { box, kit, theme } = ctx;
  const c = theme.colors;
  const capS = clamp(Math.round(Math.min(box.h * 0.09, 16)), MIN_PX, 16);
  const head = box.h >= capS * 6 ? capS * 1.6 : 0;
  if (head) kit.drawTracked(g, kit.truncate(g, caption, box.w, { size: capS, family: theme.fonts.sans }), box.x, box.y + capS, { size: capS, family: theme.fonts.sans, color: c.inkDim });
  const avail = box.h - head;
  const rowH = clamp(avail / counts.length, MIN_PX * 1.5, 48);
  const fit = Math.max(1, Math.floor(avail / rowH));
  const shown = counts.length > fit ? counts.slice(0, fit - 1) : counts;
  const rest = counts.slice(shown.length);
  const s = clamp(Math.round(rowH * 0.6), MIN_PX, 28);
  let y = box.y + head;
  const line = (name: string, n: number, top: Priority, dim = false) => {
    const num = new Intl.NumberFormat(ctx.locale).format(n);
    const fN = { size: s, family: theme.fonts.sansBold, color: dim ? c.inkDim : ink(ctx, top) };
    const nw = kit.measureTracked(g, num, fN);
    const base = y + rowH / 2 + s * 0.36;
    kit.drawTracked(g, num, box.x + box.w, base, { ...fN, align: 'right' });
    const fT = { size: s, family: theme.fonts.sans, color: dim ? c.inkDim : c.ink };
    kit.drawTracked(g, kit.truncate(g, name, Math.max(0, box.w - nw - s * 0.6), fT), box.x, base, fT);
    y += rowH;
  };
  for (const r of shown) line(r.topic, r.n, r.top);
  if (rest.length) line(`+${rest.length}`, rest.reduce((a, r) => a + r.n, 0), 1, true);
}

/** A column per topic, side by side: the number big, the name under it (wide strips). */
function columns(g: Graphics, ctx: Ctx, counts: TopicCount[], caption: string): void {
  const { box, kit, theme } = ctx;
  const c = theme.colors;
  const name = clamp(Math.round(box.h * 0.2), MIN_PX, 18);
  const colW = clamp(box.w / counts.length, box.h * 0.9, box.h * 1.8);
  const fit = Math.max(1, Math.floor(box.w / colW));
  const shown = counts.length > fit ? counts.slice(0, fit - 1) : counts;
  const rest = counts.slice(shown.length);
  const cells: { label: string; n: number; top: Priority; dim?: boolean }[] = shown.map((r) => ({ label: r.topic, n: r.n, top: r.top }));
  if (rest.length) cells.push({ label: `+${rest.length}`, n: rest.reduce((a, r) => a + r.n, 0), top: 1, dim: true });
  const numS = clamp(Math.round((box.h - name * 1.6) * 0.82), MIN_PX, 96);
  const block = numS * 0.9 + name * 1.5;
  const top = box.y + (box.h - block) / 2;
  cells.forEach((cell, i) => {
    const x = box.x + i * colW;
    const w = colW - name * 0.8;
    const num = new Intl.NumberFormat(ctx.locale).format(cell.n);
    const size = kit.fitSize(g, num, w, { size: numS, family: theme.fonts.sansBold }, MIN_PX);
    kit.drawTracked(g, num, x, top + numS * 0.86, { size, family: theme.fonts.sansBold, color: cell.dim ? c.inkDim : ink(ctx, cell.top) });
    const fN = { size: name, family: theme.fonts.sans, color: c.inkDim };
    kit.drawTracked(g, kit.truncate(g, cell.label, w, fN), x, top + numS * 0.9 + name * 1.25, fN);
  });
  void caption;
}

function render(g: Graphics, ctx: Ctx): void {
  const data = dataOf(ctx.sources);
  if (drawState(g, ctx, data)) return;
  const o = ctx.options as Opts;
  const counts = countsOf(data, o, ctx.now);
  const total = counts.reduce((a, r) => a + r.n, 0);
  if (!total) {
    if (o.counting === 'today' || (o.maxAgeMs ?? 0) <= 0) return drawMessage(g, ctx, ctx.t(NOTHING));
    return drawMessage(g, ctx, ctx.t(NOTHING), fill(ctx.t(NOTHING_SINCE), { span: spanText(ctx, o.maxAgeMs!) }));
  }
  const top = counts.reduce((a, r) => (r.top > a ? r.top : a), 1 as Priority);
  const caption = label(ctx, o);
  const { box } = ctx;
  if (o.showTotal || counts.length === 1 || box.h < 56 || box.w < 120) {
    return single(g, ctx, total, top, counts.length === 1 && !o.showTotal ? `${counts[0]!.topic} · ${caption}` : caption);
  }
  if (box.w >= box.h * 2.5) return columns(g, ctx, counts, caption);
  rows(g, ctx, counts, caption);
}

export const counter = defineWidget({
  id: 'counter',
  name: L('Notification count', 'Contador de notificaciones', 'Benachrichtigungszähler', '通知计数', '通知計數'),
  description: L(
    'How many messages today, unread or in a window, per topic or in total: a number for a tiny tile, amber or red when one of them was high or urgent.',
    'Cuántos mensajes hoy, sin leer o en una ventana, por tema o en total: un número para un recuadro diminuto, en ámbar o rojo si alguno era de prioridad alta o urgente.',
    'Wie viele Nachrichten heute, ungelesen oder in einem Zeitfenster, pro Thema oder insgesamt: eine Zahl für eine winzige Kachel, gelb oder rot, wenn eine davon hoch oder dringend war.',
    '今天、未读或某段时间内的消息数，按主题或合计：适合小格子的一个数字；若其中有高优先级或紧急消息，显示为琥珀色或红色。',
    '今天、未讀或某段時間內的訊息數，按主題或合計：適合小格子的一個數字；若其中有高優先順序或緊急訊息，顯示為琥珀色或紅色。',
  ),
  icon: 'hash',
  category: 'info',
  tags: ['ntfy', 'gotify', 'notifications', 'counter'],
  size: { min: { w: 80, h: 36 }, preferred: { w: 200, h: 120 } },
  sources: [SOURCE],
  options,
  redraw: ({ sources, now }) => agesRedraw(dataOf(sources), now),
  empty: ({ sources, options: o, now }) => {
    const d = dataOf(sources);
    return !!d && d.state !== 'unconfigured' && !countsOf(d, o as Opts, now).length;
  },
  render(g, ctx) {
    clipped(g, ctx, () => render(g, ctx));
  },
  demo: ({ now, locale }) => ({ sources: { [SOURCE]: demoData(now, locale) } }),
});
