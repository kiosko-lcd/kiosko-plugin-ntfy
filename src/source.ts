/**
 * The `ntfy/messages` source: one live connection per profile (a server
 * and its topics, or a Gotify server), the recent messages in memory, a
 * few of them in the RAM cache folder for restarts, the pictures of the
 * newest ones for «Latest», and the full-screen alerts. Push-based
 * (`watch`): a message shows as soon as the server sends it.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { defineSource, t, type Infer, type SourceContext } from '@kiosko/sdk';
import { messageAlerts } from './alerts.ts';
import { MessageCache } from './cache.ts';
import { demoData } from './demo.ts';
import { L } from './i18n.ts';
import { mask } from './privacy.ts';
import { authHeaders } from './providers/ntfy.ts';
import { baseUrl, hostOf, PROVIDER_IDS, providerOf, type ConnDeps, type ProviderOptions } from './providers/index.ts';
import { MessageStore, type StoreEvent } from './store.ts';
import { downloadThumb, pruneThumbs, thumbDir, wantThumb } from './thumbs.ts';
import type { ConnState, NotifyData } from './types.ts';

export const VERSION = '0.1.0';
export const AGENT = `kiosko-plugin-ntfy/${VERSION}`;
const HOUR = 3_600_000;

export const sourceOptions = t.object({
  provider: t.enum(PROVIDER_IDS, {
    default: 'ntfy',
    labels: { ntfy: 'ntfy', gotify: 'Gotify' },
    label: L('Server kind', 'Tipo de servidor', 'Server-Art', '服务器类型', '伺服器類型'),
  }),
  url: t.string({
    default: 'https://ntfy.sh',
    format: 'url',
    risk: 'network',
    placeholder: 'https://ntfy.sh',
    label: L('Server', 'Servidor', 'Server', '服务器', '伺服器'),
    help: L(
      'ntfy: https://ntfy.sh or your own (https://ntfy.example.com). Gotify: the address you open in the browser (http://gotify.local).',
      'ntfy: https://ntfy.sh o el tuyo (https://ntfy.example.com). Gotify: la dirección que abres en el navegador (http://gotify.local).',
      'ntfy: https://ntfy.sh oder dein eigener (https://ntfy.example.com). Gotify: die Adresse, die du im Browser öffnest (http://gotify.local).',
      'ntfy：https://ntfy.sh 或你自建的服务器（https://ntfy.example.com）。Gotify：你在浏览器中打开的网址（http://gotify.local）。',
      'ntfy：https://ntfy.sh 或你自架的伺服器（https://ntfy.example.com）。Gotify：你在瀏覽器中開啟的網址（http://gotify.local）。',
    ),
  }),
  topics: t.list(t.string({ placeholder: 'mytopic' }), {
    default: [],
    max: 30,
    label: L('Topics (ntfy)', 'Temas (ntfy)', 'Themen (ntfy)', '主题（ntfy）', '主題（ntfy）'),
    help: L(
      'One per line, as you publish to them (curl -d "backup ok" ntfy.sh/mytopic → mytopic). On ntfy.sh anyone who knows a topic can read it: pick names hard to guess.',
      'Uno por línea, tal como publicas en ellos (curl -d "backup ok" ntfy.sh/mitema → mitema). En ntfy.sh cualquiera que sepa el nombre de un tema puede leerlo: elige nombres difíciles de adivinar.',
      'Eines pro Zeile, so wie du darauf veröffentlichst (curl -d "backup ok" ntfy.sh/meinthema → meinthema). Auf ntfy.sh kann jeder ein Thema lesen, der seinen Namen kennt: wähle schwer zu erratende Namen.',
      '每行一个，与发布时的名称相同（curl -d "backup ok" ntfy.sh/mytopic → mytopic）。在 ntfy.sh 上，知道主题名的人都能读取：请取难以猜到的名称。',
      '每行一個，與發布時的名稱相同（curl -d "backup ok" ntfy.sh/mytopic → mytopic）。在 ntfy.sh 上，知道主題名稱的人都能讀取：請取難以猜到的名稱。',
    ),
  }),
  token: t.string({
    default: '',
    secret: true,
    label: L('Access token', 'Token de acceso', 'Zugriffstoken', '访问令牌', '存取權杖'),
    help: L(
      'ntfy: an access token (tk_…), for protected topics; or a user and password below. Gotify: a client token (Clients → Create client), required.',
      'ntfy: un token de acceso (tk_…), para temas protegidos; o un usuario y contraseña abajo. Gotify: un token de cliente (Clients → Create client), obligatorio.',
      'ntfy: ein Zugriffstoken (tk_…) für geschützte Themen, oder unten Benutzer und Passwort. Gotify: ein Client-Token (Clients → Create client), erforderlich.',
      'ntfy：访问令牌（tk_…），用于受保护的主题；或在下方填写用户名和密码。Gotify：客户端令牌（Clients → Create client），必填。',
      'ntfy：存取權杖（tk_…），用於受保護的主題；或在下方填入使用者名稱和密碼。Gotify：用戶端權杖（Clients → Create client），必填。',
    ),
  }),
  user: t.string({ default: '', label: L('User (ntfy)', 'Usuario (ntfy)', 'Benutzer (ntfy)', '用户名（ntfy）', '使用者名稱（ntfy）'), advanced: true }),
  password: t.string({ default: '', secret: true, label: L('Password (ntfy)', 'Contraseña (ntfy)', 'Passwort (ntfy)', '密码（ntfy）', '密碼（ntfy）'), advanced: true }),
  sinceMs: t.duration({
    default: 12 * HOUR,
    advanced: true,
    label: L('On start, fetch the last', 'Al empezar, traer las últimas', 'Beim Start die letzten holen', '启动时获取最近', '啟動時取得最近'),
    help: L(
      "ntfy: how far back to ask for the first time (ntfy.sh keeps 12 h). After that it resumes from the last message it saw, so nothing is lost while it reconnects. 0: only new ones.",
      'ntfy: hasta cuándo pedir la primera vez (ntfy.sh guarda 12 h). Después sigue desde el último mensaje que vio, así que no se pierde nada al reconectar. 0: solo los nuevos.',
      'ntfy: wie weit beim ersten Mal zurück gefragt wird (ntfy.sh hält 12 h vor). Danach geht es ab der letzten gesehenen Nachricht weiter, beim Neuverbinden geht nichts verloren. 0: nur neue.',
      'ntfy：首次连接时获取多久之前的消息（ntfy.sh 保留 12 小时）。之后从看到的最后一条消息继续，重新连接时不会漏掉。0 = 只要新的。',
      'ntfy：首次連線時取得多久之前的訊息（ntfy.sh 保留 12 小時）。之後從看到的最後一則訊息繼續，重新連線時不會漏掉。0 = 只要新的。',
    ),
  }),
  mode: t.enum(['auto', 'stream', 'poll'] as const, {
    default: 'auto',
    advanced: true,
    labels: {
      auto: L('Automatic', 'Automático', 'Automatisch', '自动', '自動'),
      stream: L('Stream', 'Flujo continuo', 'Stream', '流式', '串流'),
      poll: L('Poll every minute', 'Preguntar cada minuto', 'Jede Minute abfragen', '每分钟轮询', '每分鐘輪詢'),
    },
    label: L('How to listen (ntfy)', 'Cómo escuchar (ntfy)', 'Wie zugehört wird (ntfy)', '接收方式（ntfy）', '接收方式（ntfy）'),
    help: L(
      'Automatic: one long-lived connection, and polling every minute if a proxy on the way holds it back.',
      'Automático: una conexión que se queda abierta, y preguntar cada minuto si un proxy por el camino la retiene.',
      'Automatisch: eine dauerhaft offene Verbindung, und jede Minute abfragen, falls ein Proxy unterwegs sie zurückhält.',
      '自动：保持一个长连接；若途中的代理阻挡它，改为每分钟轮询。',
      '自動：保持一個長連線；若途中的代理伺服器擋住它，改為每分鐘輪詢。',
    ),
  }),
  maxMessages: t.integer({
    default: 50,
    min: 5,
    max: 500,
    advanced: true,
    label: L('Messages kept', 'Mensajes que se guardan', 'Gespeicherte Nachrichten', '保留的消息数', '保留的訊息數'),
    help: L(
      'In memory; the last 20 also in RAM (not on disk), so a restart of Kiosko keeps them.',
      'En memoria; los últimos 20 también en RAM (no en disco), para que un reinicio de Kiosko los conserve.',
      'Im Arbeitsspeicher; die letzten 20 auch im RAM-Cache (nicht auf der Platte), damit ein Neustart von Kiosko sie behält.',
      '保存在内存中；最后 20 条也存于内存缓存（不写入磁盘），重启 Kiosko 后仍在。',
      '保存在記憶體中；最後 20 則也存於記憶體快取（不寫入磁碟），重新啟動 Kiosko 後仍在。',
    ),
  }),
  maxImageKb: t.integer({
    default: 2048,
    min: 0,
    max: 20_480,
    unit: 'KB',
    advanced: true,
    label: L('Largest picture to show', 'Imagen más grande que mostrar', 'Größtes anzuzeigendes Bild', '显示图片的大小上限', '顯示圖片的大小上限'),
    help: L(
      'Picture attachments (PNG, JPEG, GIF, WebP) of the newest messages are downloaded, up to this size, for «Latest». 0: none.',
      'Las imágenes adjuntas (PNG, JPEG, GIF, WebP) de los mensajes más nuevos se descargan, hasta este tamaño, para «Último». 0: ninguna.',
      'Bildanhänge (PNG, JPEG, GIF, WebP) der neuesten Nachrichten werden bis zu dieser Größe für «Neueste» geladen. 0: keine.',
      '最新消息的图片附件（PNG、JPEG、GIF、WebP）在此大小以内会下载，供「最新」显示。0 = 不下载。',
      '最新訊息的圖片附件（PNG、JPEG、GIF、WebP）在此大小以內會下載，供「最新」顯示。0 = 不下載。',
    ),
  }),
  hideBodies: t.boolean({
    default: false,
    label: L('Hide the text of every message', 'Ocultar el texto de todos los mensajes', 'Text aller Nachrichten ausblenden', '隐藏所有消息的正文', '隱藏所有訊息的內文'),
    help: L(
      'Only the title, the topic and the time, in every widget and alert; no text, picture or buttons, not even in the cache.',
      'Solo el título, el tema y la hora, en todos los widgets y avisos; sin texto, imagen ni botones, tampoco en la caché.',
      'Nur Titel, Thema und Uhrzeit, in allen Widgets und Warnungen; kein Text, Bild oder Knöpfe, auch nicht im Cache.',
      '所有小组件和提醒中只显示标题、主题和时间；不显示正文、图片或按钮，缓存中也不保存。',
      '所有小工具和提醒中只顯示標題、主題和時間；不顯示內文、圖片或按鈕，快取中也不保存。',
    ),
  }),
  privateTopics: t.filter({
    label: L('Private topics', 'Temas privados', 'Private Themen', '私密主题', '私密主題'),
    help: L(
      'On these, not even the title: "New message", the topic and the time. Names with * and !: bank, health-*.',
      'En estos, ni siquiera el título: «Mensaje nuevo», el tema y la hora. Nombres con * y !: banco, salud-*.',
      'Bei diesen nicht einmal der Titel: «Neue Nachricht», Thema und Uhrzeit. Namen mit * und !: bank, gesundheit-*.',
      '这些主题连标题也不显示：只显示「新消息」、主题和时间。可用 * 和 !：bank, health-*。',
      '這些主題連標題也不顯示：只顯示「新訊息」、主題和時間。可用 * 和 !：bank, health-*。',
    ),
  }),
  priorityWarn: t.integer({
    default: 4,
    min: 0,
    max: 5,
    label: L('Warning from priority', 'Aviso desde la prioridad', 'Warnung ab Priorität', '从此优先级起警告', '從此優先順序起警告'),
    help: L('A full-screen warning (amber) for messages of this priority or higher. 4 is high. 0: never.', 'Un aviso a pantalla completa (ámbar) para los mensajes de esta prioridad o más. 4 es alta. 0: nunca.', 'Eine Vollbild-Warnung (gelb) für Nachrichten ab dieser Priorität. 4 ist hoch. 0: nie.', '此优先级及以上的消息显示全屏警告（琥珀色）。4 为高。0 = 从不。', '此優先順序及以上的訊息顯示全螢幕警告（琥珀色）。4 為高。0 = 從不。'),
  }),
  priorityAlert: t.integer({
    default: 5,
    min: 0,
    max: 5,
    label: L('Critical alert from priority', 'Alerta crítica desde la prioridad', 'Kritischer Alarm ab Priorität', '从此优先级起严重警报', '從此優先順序起嚴重警報'),
    help: L('A critical full-screen alert (red, through the screens\' quiet hours) for this priority or higher. 5 is urgent. 0: never.', 'Una alerta crítica a pantalla completa (roja, pasa las horas de silencio de las pantallas) para esta prioridad o más. 5 es urgente. 0: nunca.', 'Ein kritischer Vollbild-Alarm (rot, auch in den Ruhezeiten der Bildschirme) ab dieser Priorität. 5 ist dringend. 0: nie.', '此优先级及以上显示严重全屏警报（红色，屏幕的免打扰时段也会显示）。5 为紧急。0 = 从不。', '此優先順序及以上顯示嚴重全螢幕警報（紅色，螢幕的勿擾時段也會顯示）。5 為緊急。0 = 從不。'),
  }),
  alertTopics: t.filter({
    label: L('Topics that alert', 'Temas que avisan', 'Themen mit Warnungen', '会提醒的主题', '會提醒的主題'),
    help: L('Empty: all. Names with * and !: alerts, door-*, !test.', 'Vacío: todos. Nombres con * y !: alerts, puerta-*, !test.', 'Leer: alle. Namen mit * und !: alerts, tuer-*, !test.', '留空 = 全部。可用 * 和 !：alerts, door-*, !test。', '留空 = 全部。可用 * 和 !：alerts, door-*, !test。'),
  }),
  alertForMs: t.duration({
    default: 30 * 60_000,
    label: L('Alerts last', 'Los avisos duran', 'Warnungen dauern', '提醒持续', '提醒持續'),
    help: L('From when the message was sent, unless you mark it as seen first. 0: until seen (or the message expires).', 'Desde que se envió el mensaje, salvo que lo marques antes como visto. 0: hasta que lo veas (o caduque el mensaje).', 'Ab dem Senden der Nachricht, außer du markierst sie vorher als gesehen. 0: bis gesehen (oder die Nachricht abläuft).', '从消息发出时算起，除非你先标记为已读。0 = 直到已读（或消息过期）。', '從訊息發出時算起，除非你先標記為已讀。0 = 直到已讀（或訊息過期）。'),
    advanced: true,
  }),
  quietStart: t.string({
    default: '',
    format: 'time',
    placeholder: '23:00',
    label: L('Quiet hours from', 'Horas de silencio desde', 'Ruhezeit ab', '免打扰开始', '勿擾開始'),
    help: L('Empty: none. Screens have quiet hours of their own too (Screens → Alerts).', 'Vacío: ninguna. Las pantallas también tienen las suyas (Pantallas → Avisos).', 'Leer: keine. Bildschirme haben auch eigene (Bildschirme → Warnungen).', '留空 = 无。各屏幕也有自己的免打扰时段（屏幕 → 提醒）。', '留空 = 無。各螢幕也有自己的勿擾時段（螢幕 → 提醒）。'),
  }),
  quietEnd: t.string({ default: '', format: 'time', placeholder: '07:00', label: L('Quiet hours until', 'Horas de silencio hasta', 'Ruhezeit bis', '免打扰结束', '勿擾結束') }),
  quietLevel: t.enum(['critical', 'none'] as const, {
    default: 'critical',
    labels: { critical: L('Only critical alerts', 'Solo alertas críticas', 'Nur kritische Alarme', '只有严重警报', '只有嚴重警報'), none: L('No alerts', 'Ningún aviso', 'Keine Warnungen', '不提醒', '不提醒') },
    label: L('During quiet hours', 'Durante las horas de silencio', 'Während der Ruhezeit', '免打扰时段内', '勿擾時段內'),
  }),
});

export type SourceOptions = Infer<typeof sourceOptions>;

/** Which server and topics a cache file belongs to (the token as a hash, never itself). */
export function signature(o: Pick<ProviderOptions, 'provider' | 'url' | 'topics' | 'token'>): string {
  const topics = [...o.topics].map((x) => x.trim()).sort().join(',');
  const who = o.provider === 'gotify' ? createHash('sha256').update(o.token.trim()).digest('hex').slice(0, 12) : topics;
  return `${o.provider}|${baseUrl(o.url)}|${who}`;
}

export interface WatchDeps extends Partial<Omit<ConnDeps, 'signal' | 'agent'>> {
  /** How long to put changes together before emitting (a backlog of 50 lines is one emit). */
  emitDelayMs?: number;
  /** How long to put cache writes together. */
  saveDelayMs?: number;
  now?: () => number;
}

/**
 * What `watch` does, with what it uses injectable for tests. Returns its
 * stop, which resolves once the last messages are in the cache file (Kiosko
 * doesn't wait for it; a restart's `load` waits for that write).
 */
export function startWatch(ctx: SourceContext<SourceOptions>, emit: (d: NotifyData) => void, deps: WatchDeps = {}): () => Promise<void> {
  const o = ctx.options as unknown as ProviderOptions & SourceOptions;
  const provider = providerOf(o.provider);
  const now = deps.now ?? Date.now;
  const server = hostOf(baseUrl(o.url));
  const base: Pick<NotifyData, 'provider' | 'server'> = { provider: provider.id, server };
  if (!provider.configured(o)) {
    emit({ ...base, state: 'unconfigured', topics: [], messages: [] });
    return async () => {};
  }
  const ac = new AbortController();
  const stopAll = () => void stop();
  ctx.signal.addEventListener('abort', stopAll, { once: true });
  const store = new MessageStore(o.maxMessages);
  const cache = new MessageCache(ctx.cacheDir, signature(o), ctx.profile, deps.saveDelayMs ?? 2000);
  const thumbs = thumbDir(ctx.cacheDir, ctx.profile);
  let status: { state: ConnState; error?: string; retryAt?: number } = { state: 'connecting' };
  let timer: ReturnType<typeof setTimeout> | undefined;

  const data = (): NotifyData => {
    const topics = provider.topics(o);
    for (const m of store.messages) if (!topics.includes(m.topic)) topics.push(m.topic);
    return { ...base, ...status, topics, messages: store.messages };
  };
  const publish = () => {
    if (timer || ac.signal.aborted) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!ac.signal.aborted) emit(data());
    }, deps.emitDelayMs ?? 100);
  };
  // Nothing is saved after stop: its write is the last.
  const save = () => ac.signal.aborted || cache.schedule(() => ({ messages: store.messages, ...(store.lastId ? { lastId: store.lastId } : {}) }));

  // Pictures of the newest messages, one at a time.
  const maxBytes = o.maxImageKb * 1024;
  const tried = new Set<string>();
  let fetching = false;
  const fetchThumbs = async () => {
    if (fetching || maxBytes <= 0) return;
    fetching = true;
    try {
      for (const m of store.messages.slice(0, 3)) {
        if (ac.signal.aborted) return;
        const a = m.attachment;
        if (tried.has(m.id) || a?.file || !wantThumb(a, maxBytes, now())) continue;
        tried.add(m.id);
        const file = await downloadThumb(m.id, a, { dir: thumbs, maxBytes, server: baseUrl(o.url), headers: o.provider === 'ntfy' ? authHeaders(o) : { 'x-gotify-key': o.token.trim() } }, { fetch: deps.fetch ?? fetch, signal: ac.signal, agent: AGENT });
        if (!file) continue;
        store.messages = store.messages.map((x) => (x.id === m.id && x.attachment ? { ...x, attachment: { ...x.attachment, file } } : x));
        publish();
        save();
      }
      await pruneThumbs(thumbs, new Set(store.messages.map((m) => m.attachment?.file).filter((f): f is string => !!f)));
    } finally {
      fetching = false;
    }
  };

  const sink = {
    event(e: StoreEvent) {
      const ev = e.kind === 'message' ? { ...e, message: mask(e.message, o) } : e;
      const changed = store.apply(ev);
      save();
      if (changed) {
        publish();
        void fetchThumbs();
      }
    },
    status(s: typeof status) {
      if (s.state === status.state && s.error === status.error) return;
      status = s;
      if (s.state === 'auth' || s.state === 'retrying') ctx.log(`${server}: ${s.state}${s.error ? ` (${s.error})` : ''}`);
      publish();
    },
    lastId: () => store.lastId,
  };

  const prune = setInterval(() => {
    if (store.prune(now())) {
      publish();
      save();
    }
  }, 60_000);
  prune.unref?.();

  void (async () => {
    const saved = await cache.load();
    if (ac.signal.aborted) return;
    if (saved) {
      const alive = saved.messages
        .filter((m) => !m.expires || m.expires > now())
        .map((m) => (m.attachment?.file && !existsSync(m.attachment.file) ? { ...m, attachment: { ...m.attachment, file: undefined } as typeof m.attachment } : m));
      store.restore(alive, saved.lastId);
    }
    publish();
    await provider.run(o, sink, {
      fetch: deps.fetch ?? fetch,
      signal: ac.signal,
      agent: AGENT,
      log: (m) => ctx.log(m),
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
      ...(deps.backoffMs ? { backoffMs: deps.backoffMs } : {}),
      ...(deps.pollMs ? { pollMs: deps.pollMs } : {}),
      ...(deps.idleMs ? { idleMs: deps.idleMs } : {}),
      ...(deps.WebSocket ? { WebSocket: deps.WebSocket } : {}),
    });
  })();

  let stopped: Promise<void> | undefined;
  const stop = (): Promise<void> => {
    if (stopped) return stopped;
    ac.abort();
    ctx.signal.removeEventListener('abort', stopAll);
    clearTimeout(timer);
    clearInterval(prune);
    return (stopped = cache.flush());
  };
  return stop;
}

export const messagesSource = defineSource<typeof sourceOptions, NotifyData>({
  id: 'messages',
  name: L('Notifications (ntfy, Gotify)', 'Notificaciones (ntfy, Gotify)', 'Benachrichtigungen (ntfy, Gotify)', '通知（ntfy、Gotify）', '通知（ntfy、Gotify）'),
  description: L(
    'Messages from ntfy topics (ntfy.sh or your own server) or a Gotify server, live: one connection that stays open and resumes where it left off. With full-screen alerts for high and urgent ones. Add a profile for each server or account.',
    'Los mensajes de temas de ntfy (ntfy.sh o tu propio servidor) o de un servidor Gotify, en directo: una conexión que se queda abierta y sigue donde lo dejó. Con avisos a pantalla completa para los de prioridad alta y urgente. Añade un perfil por cada servidor o cuenta.',
    'Nachrichten aus ntfy-Themen (ntfy.sh oder dein eigener Server) oder von einem Gotify-Server, live: eine Verbindung, die offen bleibt und dort weitermacht, wo sie aufgehört hat. Mit Vollbild-Warnungen für hohe und dringende. Ein Profil pro Server oder Konto.',
    '实时接收 ntfy 主题（ntfy.sh 或自建服务器）或 Gotify 服务器的消息：一个保持打开的连接，断开后从中断处继续。高优先级和紧急消息会全屏提醒。每个服务器或账号添加一个配置。',
    '即時接收 ntfy 主題（ntfy.sh 或自架伺服器）或 Gotify 伺服器的訊息：一個保持開啟的連線，斷線後從中斷處繼續。高優先順序和緊急訊息會全螢幕提醒。每個伺服器或帳號加入一個設定檔。',
  ),
  options: sourceOptions,
  // Several servers or accounts (a self-hosted ntfy and ntfy.sh, a Gotify at home): Kiosko 0.2.12 on; each profile its own connection.
  profiles: true,
  background: true,
  watch: (ctx, emit) => startWatch(ctx, emit),
  demo: ({ now, locale }) => demoData(now, locale),
  alerts: ({ data, options, now }) => messageAlerts(data, options as never, now),
  choices: {
    topics: (d) => (d?.topics ?? []).map((x) => ({ value: x })),
  },
});
