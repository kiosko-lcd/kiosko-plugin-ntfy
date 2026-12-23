/**
 * `ntfy/list`: the recent messages, compact. A row each: a mark in its
 * priority's colour, its emoji tag as an icon, the title (or the text) and
 * how long ago; two lines with the topic and the text when the rows are
 * tall enough. Read ones (ntfy's "clear") are dimmed. "+N more" under the
 * rows when they don't all fit.
 */
import { defineWidget, drawEmpty, drawMore, listLayout, listOptions, moreLabel, t, type Box, type Graphics } from '@kiosko/sdk';
import { agesRedraw, clamp, clipped, commonOptions, dataOf, drawGlyph, drawState, MIN_PX, priorityColor, shownMessages, SOURCE, spanText, type CommonOptions, type Ctx } from './common.ts';
import { demoData } from './demo.ts';
import { L } from './i18n.ts';
import { fill, HIDDEN, NEW_MESSAGE, NOTHING, NOTHING_SINCE } from './labels.ts';
import { glyphsOf } from './tags.ts';
import { oneLine } from './text.ts';
import type { Message } from './types.ts';

const options = t.object({
  ...listOptions({ layouts: ['one-line', 'detailed'] }),
  ...commonOptions(),
  showTopic: t.boolean({
    default: true,
    label: L('Show the topic', 'Mostrar el tema', 'Thema zeigen', '显示主题', '顯示主題'),
  }),
});

const SIZES = { 'one-line': { min: 22, max: 40 }, detailed: { min: 40, max: 76 } };

function row(g: Graphics, ctx: Ctx, m: Message, r: Box, detailed: boolean, textSize: number, detailSize: number, showTopic: boolean, more?: string): void {
  const { kit, theme } = ctx;
  const c = theme.colors;
  // A bit under the plan's in two lines. No ceiling of its own: in a big tile the rows grow, and the text with them.
  const k = detailed ? 0.95 : 1;
  const ts = Math.max(MIN_PX, Math.round(textSize * k));
  const ds = Math.max(MIN_PX, Math.round(detailSize * k));
  const barW = clamp(Math.round(r.h * 0.08), 3, Math.max(5, Math.round(r.h * 0.05)));
  const barH = detailed ? r.h * 0.72 : Math.min(r.h * 0.7, ts * 1.2);
  g.fillStyle = priorityColor(ctx, m.priority);
  g.fillRect(r.x, r.y + (r.h - barH) / 2, barW, barH);
  let x = r.x + barW + Math.round(ts * 0.55);
  const right = r.x + r.w;
  const line1 = detailed ? r.y + r.h * 0.5 - ts * 0.12 : r.y + r.h / 2 + ts * 0.36;
  const fAge = { size: clamp(Math.round(ts * 0.8), MIN_PX, Math.max(20, Math.round(ts * 0.66))), family: theme.fonts.sans, color: c.inkDim };
  const age = more ?? ctx.fmt.ago(m.time, { suffix: false });
  const ageW = kit.measureTracked(g, age, fAge);
  let end = right;
  if (r.w - (x - r.x) > ageW + ts * 4) {
    kit.drawTracked(g, age, right, line1, { ...fAge, align: 'right' });
    end -= ageW + ts * 0.6;
  }
  const glyph = glyphsOf(m.tags, 1)[0];
  if (glyph && end - x > ts * 5) {
    drawGlyph(g, ctx, glyph, x, line1 - ts * 0.84, ts * 0.9);
    x += ts * 1.2;
  }
  const masked = m.masked === 'all';
  const title = masked ? ctx.t(NEW_MESSAGE) : oneLine(m.title || m.body || ctx.t(NEW_MESSAGE));
  const fTitle = { size: ts, family: m.priority >= 4 && !m.read ? theme.fonts.sansBold : theme.fonts.sans, color: m.read ? c.inkDim : c.ink };
  const shown = kit.truncate(g, title, Math.max(0, end - x), fTitle);
  const tw = kit.drawTracked(g, shown, x, line1, fTitle);
  const fDetail = { size: ds, family: theme.fonts.sans, color: c.inkDim };
  if (detailed) {
    const parts: string[] = [];
    if (showTopic) parts.push(m.topic);
    if (m.masked === 'body') parts.push(ctx.t(HIDDEN));
    else if (m.title && m.body) parts.push(oneLine(m.body));
    if (parts.length) kit.drawTracked(g, kit.truncate(g, parts.join(' · '), right - x, fDetail), x, line1 + ds * 1.35, fDetail);
  } else if (showTopic) {
    // The topic after the title, when it fits.
    const rest = end - x - tw - ts * 0.6;
    const topic = kit.truncate(g, m.topic, rest, fDetail);
    if (rest > ts * 2.5 && topic !== '…') kit.drawTracked(g, topic, x + tw + ts * 0.6, line1, { ...fDetail, color: c.inkFaint });
  }
}

function render(g: Graphics, ctx: Ctx): void {
  const data = dataOf(ctx.sources);
  if (drawState(g, ctx, data)) return;
  const o = ctx.options as CommonOptions & { rows: number; layout: string; showTopic: boolean };
  const items = shownMessages(data, o, ctx.now);
  if (!items.length) {
    const msg = (o.maxAgeMs ?? 0) > 0 ? fill(ctx.t(NOTHING_SINCE), { span: spanText(ctx, o.maxAgeMs!) }) : ctx.t(NOTHING);
    return drawEmpty(g, ctx, msg);
  }
  const plan = listLayout(ctx.box, items.length, o, {
    sizes: SIZES,
    auto: (box, n) => (box.h / Math.max(1, n) >= 46 && box.w >= 220 ? 'detailed' : 'one-line'),
  });
  // In a strip too thin for the "+N more" line under the row, it goes at the row's right end instead of the age.
  const squeezed = plan.hidden > 0 && (!plan.more || Math.round(plan.more.h * 0.62) < MIN_PX);
  plan.rows.forEach((r, i) => row(g, ctx, items[i]!, r, plan.layout === 'detailed', plan.textSize, plan.detailSize, o.showTopic !== false, squeezed && i === plan.rows.length - 1 ? moreLabel(plan.hidden, ctx.t) : undefined));
  if (!squeezed) drawMore(g, ctx, plan, { indent: 12 });
}

export const list = defineWidget({
  id: 'list',
  name: L('Notifications', 'Notificaciones', 'Benachrichtigungen', '通知列表', '通知列表'),
  description: L(
    'The recent messages, a row each: priority, title and how long ago, with the topic and the text on a second line when there is room. Read ones are dimmed.',
    'Los mensajes recientes, uno por fila: prioridad, título y hace cuánto, con el tema y el texto en una segunda línea si hay sitio. Los leídos, atenuados.',
    'Die letzten Nachrichten, eine pro Zeile: Priorität, Titel und wie lange her, mit Thema und Text in einer zweiten Zeile, wenn Platz ist. Gelesene abgeblendet.',
    '最近的消息，每条一行：优先级、标题和发送时间；空间足够时第二行显示主题和正文。已读的消息变暗显示。',
    '最近的訊息，每則一行：優先順序、標題和傳送時間；空間足夠時第二行顯示主題和內文。已讀的訊息變暗顯示。',
  ),
  icon: 'list',
  category: 'info',
  tags: ['ntfy', 'gotify', 'notifications', 'push'],
  size: { min: { w: 160, h: 36 }, preferred: { w: 400, h: 240 } },
  sources: [SOURCE],
  options,
  redraw: ({ sources, now }) => agesRedraw(dataOf(sources), now),
  empty: ({ sources, options: o, now }) => {
    const d = dataOf(sources);
    return !!d && d.state !== 'unconfigured' && !shownMessages(d, o as CommonOptions, now).length;
  },
  render(g, ctx) {
    clipped(g, ctx, () => render(g, ctx));
  },
  demo: ({ now, locale }) => ({ sources: { [SOURCE]: demoData(now, locale) } }),
});
