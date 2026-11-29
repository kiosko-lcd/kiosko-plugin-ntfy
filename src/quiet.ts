/**
 * Quiet hours, the way Kiosko's screens have them (`HH:MM` local time, the
 * start included and the end not; a start after the end goes across
 * midnight, 22:00–07:00). The SDK doesn't export the core's helper, so it
 * is repeated here with the same rules: an unreadable time, or the same
 * start and end, is no quiet hours at all.
 */
const minutesOf = (hhmm: string | undefined): number => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm?.trim() ?? '');
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

export function inQuietHours(start: string | undefined, end: string | undefined, now: number): boolean {
  const a = minutesOf(start), b = minutesOf(end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return false;
  const d = new Date(now);
  const t = d.getHours() * 60 + d.getMinutes();
  return a < b ? t >= a && t < b : t >= a || t < b;
}
