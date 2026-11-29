/**
 * ntfy tags. ntfy shows a tag that is the short name of an emoji
 * (`warning`, `white_check_mark`, `rotating_light`, the gemoji names
 * GitHub and Slack use) as that emoji before the title, and lists the
 * other tags under the message. Kiosko's fonts have no emoji, so here:
 *
 * - emoji tags that mean a state (a warning, a success, a failure, an
 *   alarm) are drawn as a small icon in that state's colour;
 * - the other emoji tags are written as words ("floppy disk");
 * - plain tags are written as `#tag`.
 *
 * Full-screen alerts get a Lucide icon of the panel's for the first tag
 * that has one (`rotating_light` → siren, `fire` → flame…).
 */

/** The state an emoji stands for, drawn as an icon. */
export type Glyph = 'warn' | 'ok' | 'bad' | 'alarm' | 'info';

/**
 * The emoji names ntfy users send most (from ntfy's docs, Home Assistant,
 * Uptime Kuma and GitHub Actions recipes), with the emoji itself. ntfy
 * knows every gemoji name; any other one is written as words, which reads
 * the same.
 */
export const EMOJI: Record<string, string> = {
  '+1': '👍', '-1': '👎', thumbsup: '👍', thumbsdown: '👎', warning: '⚠️', rotating_light: '🚨', no_entry: '⛔', no_entry_sign: '🚫',
  x: '❌', heavy_check_mark: '✔️', white_check_mark: '✅', ballot_box_with_check: '☑️', heavy_multiplication_x: '✖️', exclamation: '❗',
  heavy_exclamation_mark: '❗', bangbang: '‼️', question: '❓', information_source: 'ℹ️', red_circle: '🔴', green_circle: '🟢',
  yellow_circle: '🟡', orange_circle: '🟠', large_blue_circle: '🔵', white_circle: '⚪', black_circle: '⚫', skull: '💀',
  skull_and_crossbones: '☠️', fire: '🔥', boom: '💥', zap: '⚡', bell: '🔔', no_bell: '🔕', loudspeaker: '📢', mega: '📣',
  tada: '🎉', partying_face: '🥳', rocket: '🚀', sparkles: '✨', star: '⭐', heart: '❤️', broken_heart: '💔', bug: '🐛',
  computer: '💻', desktop_computer: '🖥️', floppy_disk: '💾', cd: '💿', dvd: '📀', minidisc: '💽', package: '📦', gear: '⚙️',
  wrench: '🔧', hammer: '🔨', hammer_and_wrench: '🛠️', lock: '🔒', unlock: '🔓', key: '🔑', shield: '🛡️', door: '🚪',
  house: '🏠', house_with_garden: '🏡', bulb: '💡', electric_plug: '🔌', battery: '🔋', low_battery: '🪫', thermometer: '🌡️',
  droplet: '💧', sweat_drops: '💦', ocean: '🌊', cloud: '☁️', sunny: '☀️', snowflake: '❄️', umbrella: '☔', cloud_with_lightning: '🌩️',
  tornado: '🌪️', earth_africa: '🌍', globe_with_meridians: '🌐', satellite: '📡', signal_strength: '📶', telephone: '☎️',
  telephone_receiver: '📞', phone: '☎️', iphone: '📱', email: '📧', envelope: '✉️', incoming_envelope: '📨', mailbox: '📫',
  calendar: '📅', date: '📅', alarm_clock: '⏰', hourglass: '⌛', hourglass_flowing_sand: '⏳', stopwatch: '⏱️', clock: '🕐',
  chart_with_upwards_trend: '📈', chart_with_downwards_trend: '📉', bar_chart: '📊', moneybag: '💰', dollar: '💵', euro: '💶',
  credit_card: '💳', shopping_cart: '🛒', truck: '🚚', car: '🚗', bike: '🚲', camera: '📷', video_camera: '📹', movie_camera: '🎥',
  tv: '📺', musical_note: '🎵', headphones: '🎧', microphone: '🎤', book: '📖', memo: '📝', pencil: '✏️', clipboard: '📋',
  pushpin: '📌', paperclip: '📎', link: '🔗', mag: '🔍', eyes: '👀', wave: '👋', clap: '👏', pray: '🙏', muscle: '💪', robot: '🤖',
  ghost: '👻', alien: '👽', cat: '🐱', dog: '🐶', penguin: '🐧', whale: '🐳', turtle: '🐢', snake: '🐍', baby: '👶', man: '👨',
  woman: '👩', walking: '🚶', runner: '🚶', smile: '😄', grin: '😁', joy: '😂', sob: '😭', cry: '😢', rage: '😡', scream: '😱',
  thinking: '🤔', sleeping: '😴', zzz: '💤', poop: '💩', hankey: '💩', coffee: '☕', beer: '🍺', pizza: '🍕', cake: '🍰',
  gift: '🎁', trophy: '🏆', medal_sports: '🏅', checkered_flag: '🏁', triangular_flag_on_post: '🚩', white_flag: '🏳️',
  recycle: '♻️', wastebasket: '🗑️', arrow_up: '⬆️', arrow_down: '⬇️', arrows_counterclockwise: '🔄', repeat: '🔁',
  new: '🆕', up: '🆙', ok: '🆗', sos: '🆘', cool: '🆒', free: '🆓', stop_sign: '🛑', construction: '🚧', ambulance: '🚑',
  fire_engine: '🚒', police_car: '🚓', hospital: '🏥', pill: '💊', syringe: '💉', dna: '🧬', microscope: '🔬', test_tube: '🧪',
  seedling: '🌱', herb: '🌿', deciduous_tree: '🌳', fallen_leaf: '🍂', washing_machine: '🧺', basket: '🧺', broom: '🧹',
  toilet: '🚽', bathtub: '🛁', shower: '🚿', bed: '🛏️', couch_and_lamp: '🛋️', plant: '🪴', potted_plant: '🪴',
};

const GLYPHS: Record<string, Glyph> = {
  warning: 'warn', exclamation: 'warn', heavy_exclamation_mark: 'warn', bangbang: 'warn', construction: 'warn', yellow_circle: 'warn',
  orange_circle: 'warn', low_battery: 'warn',
  white_check_mark: 'ok', heavy_check_mark: 'ok', ballot_box_with_check: 'ok', '+1': 'ok', thumbsup: 'ok', tada: 'ok',
  partying_face: 'ok', green_circle: 'ok', ok: 'ok', trophy: 'ok', checkered_flag: 'ok',
  x: 'bad', heavy_multiplication_x: 'bad', no_entry: 'bad', no_entry_sign: 'bad', red_circle: 'bad', skull: 'bad',
  skull_and_crossbones: 'bad', '-1': 'bad', thumbsdown: 'bad', broken_heart: 'bad', stop_sign: 'bad', boom: 'bad',
  rotating_light: 'alarm', sos: 'alarm', fire: 'alarm', ambulance: 'alarm', fire_engine: 'alarm', police_car: 'alarm',
  information_source: 'info', large_blue_circle: 'info', bulb: 'info',
};

/** Lucide icons the panel draws on a full-screen alert (see Kiosko's docs/plugins.md, Alerts). */
const ALERT_ICONS: Record<string, string> = {
  rotating_light: 'siren', sos: 'siren', police_car: 'siren', ambulance: 'siren', fire_engine: 'siren',
  warning: 'triangle-alert', exclamation: 'triangle-alert', heavy_exclamation_mark: 'triangle-alert', bangbang: 'triangle-alert', construction: 'triangle-alert',
  no_entry: 'octagon-alert', no_entry_sign: 'octagon-alert', stop_sign: 'octagon-alert',
  x: 'circle-x', heavy_multiplication_x: 'circle-x', red_circle: 'circle-x', skull: 'circle-x', skull_and_crossbones: 'circle-x',
  fire: 'flame', boom: 'flame', droplet: 'droplet', sweat_drops: 'droplet', ocean: 'waves', zap: 'zap', electric_plug: 'zap',
  battery: 'zap', low_battery: 'zap', bell: 'bell', loudspeaker: 'bell-ring', mega: 'bell-ring', alarm_clock: 'bell-ring',
  door: 'door-open', house: 'door-open', telephone: 'phone', telephone_receiver: 'phone-incoming', phone: 'phone', iphone: 'phone',
  email: 'mail', envelope: 'mail', incoming_envelope: 'mail', mailbox: 'mail', bug: 'bug', lock: 'shield-alert', shield: 'shield-alert',
  key: 'shield-alert', thermometer: 'thermometer', snowflake: 'thermometer', cloud_with_lightning: 'cloud-lightning', tornado: 'wind',
  chart_with_downwards_trend: 'activity', chart_with_upwards_trend: 'activity', bar_chart: 'activity', signal_strength: 'activity',
  satellite: 'activity', information_source: 'info',
};

const norm = (tag: string) => tag.trim().toLowerCase().replace(/^:|:$/g, '');

export const isEmojiTag = (tag: string): boolean => norm(tag) in EMOJI;

/** The icon states of a message's emoji tags, at most `max`, without repeats, in the order sent. */
export function glyphsOf(tags: readonly string[], max = 2): Glyph[] {
  const out: Glyph[] = [];
  for (const t of tags) {
    const g = GLYPHS[norm(t)];
    if (g && !out.includes(g)) out.push(g);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * The tags as words for the small print: emoji ones that have no icon as
 * their name ("floppy disk"), the rest as `#tag`. Emoji tags drawn as icons
 * are left out.
 */
export function tagWords(tags: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const t = norm(raw);
    if (!t || GLYPHS[t]) continue;
    out.push(t in EMOJI ? t.replace(/_/g, ' ') : `#${raw.trim()}`);
  }
  return [...new Set(out)];
}

/** The first tag the panel has an alert icon for. */
export function alertIconOf(tags: readonly string[]): string | undefined {
  for (const t of tags) {
    const icon = ALERT_ICONS[norm(t)];
    if (icon) return icon;
  }
  return undefined;
}
