/**
 * Notifications from your phone, servers and scripts on the panel: ntfy
 * topics (ntfy.sh or your own server) or a Gotify server, live, with the
 * newest message big, a list of recent ones and a count per topic, and a
 * full-screen alert for the urgent ones. Home Assistant, Uptime Kuma,
 * Grafana, GitHub Actions, Proxmox, Synology, cron scripts and the ntfy
 * app already speak ntfy: one plugin connects all of them to the panel.
 */
import { definePlugin } from '@kiosko/sdk';
import { L, LANGUAGES } from './i18n.ts';
import { messagesSource, VERSION } from './source.ts';
import { counter } from './widget-counter.ts';
import { latest } from './widget-latest.ts';
import { list } from './widget-list.ts';

export { messagesSource, startWatch, signature, sourceOptions } from './source.ts';
export { latest } from './widget-latest.ts';
export { list } from './widget-list.ts';
export { counter, countsOf } from './widget-counter.ts';
export { messageAlerts, levelOf } from './alerts.ts';
export { MessageStore } from './store.ts';
export { MessageCache } from './cache.ts';
export { mask } from './privacy.ts';
export { inQuietHours } from './quiet.ts';
export * from './providers/index.ts';
export type * from './types.ts';

export default definePlugin({
  id: 'ntfy',
  name: L('Notifications (ntfy)', 'Notificaciones (ntfy)', 'Benachrichtigungen (ntfy)', '通知（ntfy）', '通知（ntfy）'),
  version: VERSION,
  description: L(
    'Notifications from your phone, servers and scripts on the panel: ntfy topics (ntfy.sh or your own server) or a Gotify server, live. The newest message big, a list of recent ones and a count per topic, with a full-screen alert for urgent ones. Home Assistant, Uptime Kuma, Grafana, GitHub Actions, Proxmox, cron scripts and the ntfy app already speak it.',
    'Las notificaciones de tu móvil, tus servidores y tus scripts en el panel: temas de ntfy (ntfy.sh o tu propio servidor) o un servidor Gotify, en directo. El mensaje más nuevo en grande, una lista de los recientes y un contador por tema, con un aviso a pantalla completa para los urgentes. Home Assistant, Uptime Kuma, Grafana, GitHub Actions, Proxmox, los scripts de cron y la app de ntfy ya lo hablan.',
    'Benachrichtigungen von deinem Handy, deinen Servern und Skripten auf dem Panel: ntfy-Themen (ntfy.sh oder dein eigener Server) oder ein Gotify-Server, live. Die neueste Nachricht groß, eine Liste der letzten und ein Zähler pro Thema, mit einer Vollbild-Warnung für dringende. Home Assistant, Uptime Kuma, Grafana, GitHub Actions, Proxmox, Cron-Skripte und die ntfy-App sprechen es schon.',
    '在副屏上显示来自手机、服务器和脚本的通知：ntfy 主题（ntfy.sh 或自建服务器）或 Gotify 服务器，实时接收。大字显示最新消息，列出最近的消息，并按主题计数；紧急消息全屏提醒。Home Assistant、Uptime Kuma、Grafana、GitHub Actions、Proxmox、cron 脚本和 ntfy 应用都已支持它。',
    '在面板上顯示來自手機、伺服器和指令碼的通知：ntfy 主題（ntfy.sh 或自架伺服器）或 Gotify 伺服器，即時接收。大字顯示最新訊息，列出最近的訊息，並按主題計數；緊急訊息全螢幕提醒。Home Assistant、Uptime Kuma、Grafana、GitHub Actions、Proxmox、cron 指令碼和 ntfy 應用程式都已支援它。',
  ),
  author: 'Loksly',
  license: 'MIT',
  homepage: 'https://github.com/kiosko-lcd/kiosko-plugin-ntfy#readme',
  repository: 'https://github.com/kiosko-lcd/kiosko-plugin-ntfy',
  icon: 'bell',
  sdk: '^0.2.0',
  platforms: ['linux', 'darwin', 'win32'],
  languages: LANGUAGES,
  // ntfy.sh by default; your own ntfy or Gotify server, on the internet or at home.
  permissions: { network: ['ntfy.sh', 'user', 'lan'] },
  resources: { memoryMb: 15, cpu: 'low' },
  widgets: [latest, list, counter],
  sources: [messagesSource],
  templates: [
    {
      id: 'inbox',
      name: L('Notifications', 'Notificaciones', 'Benachrichtigungen', '通知', '通知'),
      icon: 'bell',
      wide: [
        { x: 0, y: 0, w: 0.55, h: 1, widgets: ['latest'] },
        { x: 0.55, y: 0, w: 0.45, h: 0.75, widgets: ['list'] },
        { x: 0.55, y: 0.75, w: 0.45, h: 0.25, widgets: [['counter', { showTotal: true }]] },
      ],
      tall: [
        { x: 0, y: 0, w: 1, h: 0.45, widgets: ['latest'] },
        { x: 0, y: 0.45, w: 1, h: 0.55, widgets: ['list'] },
      ],
    },
  ],
});
