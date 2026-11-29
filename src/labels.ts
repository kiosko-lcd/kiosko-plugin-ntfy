/** Every text the widgets and alerts paint, in the plugin's five languages. */
import { L } from './i18n.ts';

/** `{name}` placeholders. */
export const fill = (s: string, v: Record<string, string>): string => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');

export const NEW_MESSAGE = L('New message', 'Mensaje nuevo', 'Neue Nachricht', '新消息', '新訊息');
export const CONNECTING = L('Connecting to {server}…', 'Conectando con {server}…', 'Verbinde mit {server} …', '正在连接 {server}…', '正在連線到 {server}…');
export const WAITING = L('Waiting for notifications…', 'Esperando notificaciones…', 'Warte auf Benachrichtigungen …', '正在等待通知…', '正在等待通知…');
export const NOT_SET_UP = L('Notifications not set up', 'Notificaciones sin configurar', 'Benachrichtigungen nicht eingerichtet', '通知尚未设置', '通知尚未設定');
export const NTFY_HOW = L(
  'Add your ntfy topics in Settings → Data sources',
  'Añade tus temas de ntfy en Ajustes → Fuentes de datos',
  'Trage deine ntfy-Themen unter Einstellungen → Datenquellen ein',
  '请在“设置 → 数据源”中添加你的 ntfy 主题',
  '請在「設定 → 資料來源」中加入你的 ntfy 主題',
);
export const GOTIFY_HOW = L(
  'Set the Gotify server and a client token in Settings → Data sources',
  'Pon el servidor de Gotify y un token de cliente en Ajustes → Fuentes de datos',
  'Gotify-Server und Client-Token unter Einstellungen → Datenquellen eintragen',
  '请在“设置 → 数据源”中填写 Gotify 服务器和客户端令牌',
  '請在「設定 → 資料來源」中填入 Gotify 伺服器和用戶端權杖',
);
export const REFUSED = L('{server} refused the login', '{server} ha rechazado el acceso', '{server} hat die Anmeldung abgelehnt', '{server} 拒绝了登录', '{server} 拒絕了登入');
export const REFUSED_HOW = L(
  'Check the token or the user and password in Settings → Data sources',
  'Revisa el token o el usuario y la contraseña en Ajustes → Fuentes de datos',
  'Prüfe Token oder Benutzer und Passwort unter Einstellungen → Datenquellen',
  '请在“设置 → 数据源”中检查令牌或用户名和密码',
  '請在「設定 → 資料來源」中檢查權杖或使用者名稱和密碼',
);
export const RETRYING = L('Reconnecting to {server}', 'Reconectando con {server}', 'Neu verbinden mit {server}', '正在重新连接 {server}', '正在重新連線到 {server}');
export const OFFLINE = L('offline', 'sin conexión', 'getrennt', '已断开', '已斷線');
export const NOTHING = L('No notifications', 'Sin notificaciones', 'Keine Benachrichtigungen', '没有通知', '沒有通知');
export const NOTHING_SINCE = L('Nothing in the last {span}', 'Nada en las últimas {span}', 'Nichts in den letzten {span}', '最近 {span}没有消息', '最近 {span}沒有訊息');
export const FILE = L('File: {name}', 'Archivo: {name}', 'Datei: {name}', '文件：{name}', '檔案：{name}');
export const IMAGE = L('Picture: {name}', 'Imagen: {name}', 'Bild: {name}', '图片：{name}', '圖片：{name}');
export const HIDDEN = L('Text hidden', 'Texto oculto', 'Text ausgeblendet', '内容已隐藏', '內容已隱藏');
export const TODAY = L('today', 'hoy', 'heute', '今天', '今天');
export const UNREAD = L('unread', 'sin leer', 'ungelesen', '未读', '未讀');
export const IN_SPAN = L('in {span}', 'en {span}', 'in {span}', '{span}内', '{span}內');
export const TOTAL = L('All', 'Todos', 'Alle', '全部', '全部');

/** The priorities by name, as ntfy calls them. */
export const PRIORITY_NAMES = {
  1: L('min', 'mínima', 'minimal', '最低', '最低'),
  2: L('low', 'baja', 'niedrig', '低', '低'),
  3: L('default', 'normal', 'normal', '默认', '預設'),
  4: L('high', 'alta', 'hoch', '高', '高'),
  5: L('urgent', 'urgente', 'dringend', '紧急', '緊急'),
} as const;
