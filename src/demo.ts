/**
 * Sample messages for the gallery, the editor and the screenshots: what a
 * home with a NAS, Uptime Kuma, Home Assistant, a backup script and GitHub
 * Actions sends in a day. In the user's language (Chinese for a Chinese
 * Kiosko), since messages are written by people.
 */
import { createCanvas, type Canvas } from '@napi-rs/canvas';
import type { Message, NotifyData } from './types.ts';

const MIN = 60_000;

type Lang = 'en' | 'es' | 'de' | 'zh-Hans' | 'zh-Hant';
const langOf = (locale: string): Lang => {
  const l = locale.toLowerCase();
  if (l.startsWith('zh')) return /hant|tw|hk|mo/.test(l) ? 'zh-Hant' : 'zh-Hans';
  return l.startsWith('es') ? 'es' : l.startsWith('de') ? 'de' : 'en';
};

const TEXTS: Record<Lang, [string, string][]> = {
  en: [
    ['Motion in the garden', 'Camera 2 · back door'],
    ['nas.local is down', 'Uptime Kuma: no answer for 2 min (timeout after 48 s)'],
    ['Backup finished', 'alpha: 12.4 GB in 3 min, 0 errors'],
    ['Washing machine done', 'The 40 °C cotton programme has finished'],
    ['Deploy succeeded', 'kiosko-lcd/site · main · 1 min 42 s'],
    ['Phone charged', 'Pixel 8 · 100 %'],
    ['Disk almost full', '/dev/sda1 at 92 % on proxmox'],
  ],
  es: [
    ['Movimiento en el jardín', 'Cámara 2 · puerta trasera'],
    ['nas.local no responde', 'Uptime Kuma: sin respuesta desde hace 2 min (tiempo agotado a los 48 s)'],
    ['Copia de seguridad terminada', 'alpha: 12,4 GB en 3 min, 0 errores'],
    ['Lavadora terminada', 'El programa de algodón a 40 °C ha acabado'],
    ['Despliegue correcto', 'kiosko-lcd/site · main · 1 min 42 s'],
    ['Móvil cargado', 'Pixel 8 · 100 %'],
    ['Disco casi lleno', '/dev/sda1 al 92 % en proxmox'],
  ],
  de: [
    ['Bewegung im Garten', 'Kamera 2 · Hintertür'],
    ['nas.local ist nicht erreichbar', 'Uptime Kuma: seit 2 Min. keine Antwort (Zeitüberschreitung nach 48 s)'],
    ['Sicherung abgeschlossen', 'alpha: 12,4 GB in 3 Min., 0 Fehler'],
    ['Waschmaschine fertig', 'Das Programm Baumwolle 40 °C ist beendet'],
    ['Deployment erfolgreich', 'kiosko-lcd/site · main · 1 Min. 42 s'],
    ['Handy geladen', 'Pixel 8 · 100 %'],
    ['Festplatte fast voll', '/dev/sda1 zu 92 % belegt auf proxmox'],
  ],
  'zh-Hans': [
    ['花园有动静', '2 号摄像头 · 后门'],
    ['nas.local 无法访问', 'Uptime Kuma：2 分钟无响应（48 秒后超时）'],
    ['备份完成', 'alpha：12.4 GB，用时 3 分钟，0 个错误'],
    ['洗衣机已洗完', '40 °C 棉织物程序已结束'],
    ['部署成功', 'kiosko-lcd/site · main · 1 分 42 秒'],
    ['手机已充满', 'Pixel 8 · 100%'],
    ['磁盘快满了', 'proxmox 上的 /dev/sda1 已用 92%'],
  ],
  'zh-Hant': [
    ['花園有動靜', '2 號攝影機 · 後門'],
    ['nas.local 無法連線', 'Uptime Kuma：2 分鐘沒有回應（48 秒後逾時）'],
    ['備份完成', 'alpha：12.4 GB，用時 3 分鐘，0 個錯誤'],
    ['洗衣機已洗好', '40 °C 棉質衣物程序已結束'],
    ['部署成功', 'kiosko-lcd/site · main · 1 分 42 秒'],
    ['手機已充飽', 'Pixel 8 · 100%'],
    ['磁碟快滿了', 'proxmox 上的 /dev/sda1 已用 92%'],
  ],
};

/** The sample messages, newest first. */
export function demoMessages(now: number, locale = 'en'): Message[] {
  const tx = TEXTS[langOf(locale)];
  const at = (min: number) => now - min * MIN;
  const m = (i: number, o: Omit<Message, 'title' | 'body' | 'key'>): Message => ({ ...o, key: o.id, title: tx[i]![0], body: tx[i]![1] });
  return [
    m(0, { id: 'dEm0gArdEn01', time: at(2), topic: 'home', priority: 4, tags: ['camera'], attachment: { name: 'garden.jpg', type: 'image/jpeg', size: 48_211 }, actions: ['Open camera'] }),
    m(1, { id: 'dEm0nAsdOwn2', time: at(26), topic: 'servers', priority: 5, tags: ['rotating_light', 'uptime-kuma'], click: 'https://status.example.com' }),
    m(2, { id: 'dEm0bAckUp03', time: at(64), topic: 'backups', priority: 3, tags: ['white_check_mark', 'cron'] }),
    m(3, { id: 'dEm0wAsHer04', time: at(118), topic: 'home', priority: 3, tags: ['basket'] }),
    m(4, { id: 'dEm0dEpLoy05', time: at(190), topic: 'github', priority: 3, tags: ['rocket'], read: true }),
    m(5, { id: 'dEm0pHoNe006', time: at(305), topic: 'phone', priority: 2, tags: ['battery'] }),
    m(6, { id: 'dEm0dIsK0007', time: at(470), topic: 'servers', priority: 4, tags: ['warning', 'floppy_disk'] }),
  ];
}

export function demoData(now: number, locale = 'en'): NotifyData {
  return { provider: 'ntfy', server: 'ntfy.sh', state: 'live', topics: ['home', 'servers', 'backups', 'github', 'phone'], messages: demoMessages(now, locale) };
}

let picture: Canvas | undefined;

/** A camera's snapshot of a garden at dusk, painted once: the demo's picture attachment. */
export function demoPicture(): Canvas {
  if (picture) return picture;
  const w = 320, h = 200;
  const c = createCanvas(w, h);
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, h * 0.6);
  sky.addColorStop(0, '#1d2b4a');
  sky.addColorStop(1, '#c9805a');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  // Hills, the lawn and a fence.
  g.fillStyle = '#2d3a35';
  g.beginPath();
  g.moveTo(0, h * 0.55);
  g.quadraticCurveTo(w * 0.3, h * 0.42, w * 0.6, h * 0.52);
  g.quadraticCurveTo(w * 0.8, h * 0.58, w, h * 0.5);
  g.lineTo(w, h);
  g.lineTo(0, h);
  g.fill();
  const lawn = g.createLinearGradient(0, h * 0.6, 0, h);
  lawn.addColorStop(0, '#3f5b3a');
  lawn.addColorStop(1, '#22331f');
  g.fillStyle = lawn;
  g.fillRect(0, h * 0.62, w, h * 0.38);
  g.fillStyle = '#5a4634';
  for (let x = 6; x < w; x += 18) g.fillRect(x, h * 0.5, 8, h * 0.16);
  g.fillRect(0, h * 0.54, w, 4);
  // A cat crossing the lawn.
  g.fillStyle = '#0f0f12';
  g.beginPath();
  g.ellipse(w * 0.58, h * 0.8, 26, 13, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(w * 0.66, h * 0.72, 10, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(w * 0.635, h * 0.69);
  g.lineTo(w * 0.645, h * 0.63);
  g.lineTo(w * 0.655, h * 0.69);
  g.moveTo(w * 0.665, h * 0.69);
  g.lineTo(w * 0.678, h * 0.63);
  g.lineTo(w * 0.685, h * 0.7);
  g.fill();
  g.strokeStyle = '#0f0f12';
  g.lineWidth = 5;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(w * 0.5, h * 0.8);
  g.quadraticCurveTo(w * 0.44, h * 0.76, w * 0.46, h * 0.66);
  g.stroke();
  // The camera's stamp.
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fillRect(0, h - 18, w, 18);
  g.fillStyle = '#e8e8e8';
  g.font = '11px sans-serif';
  g.fillText('CAM 2  BACK DOOR', 6, h - 5);
  // A motion box.
  g.strokeStyle = '#f2c14e';
  g.lineWidth = 2;
  g.strokeRect(w * 0.4, h * 0.6, w * 0.32, h * 0.3);
  return (picture = c);
}
