// Business time zone. Quarters, "today" and date-only values are interpreted in this zone.
const APP_TIME_ZONE = process.env.NEXT_PUBLIC_APP_TIME_ZONE || 'America/New_York';

const offsetFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** Offset of APP_TIME_ZONE from UTC at the given instant, in ms (DST-aware). */
function zoneOffsetMs(date: Date) {
  const parts: Record<string, number> = {};
  for (const part of offsetFormatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATE_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const EXPLICIT_TIME_ZONE_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

export function nowLocal() {
  return new Date();
}

export function getLocalParts(date = nowLocal()) {
  const shifted = new Date(date.getTime() + zoneOffsetMs(date));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    millisecond: shifted.getUTCMilliseconds(),
  };
}

export function fromLocalParts(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0,
) {
  const wallClock = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
  let instant = wallClock - zoneOffsetMs(new Date(wallClock));
  instant = wallClock - zoneOffsetMs(new Date(instant));
  return new Date(instant);
}

export function parseLocalDate(value?: string | Date | null) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;

  const text = String(value).trim();
  if (!text) return null;

  const dateOnly = DATE_ONLY_RE.exec(text);
  if (dateOnly) {
    return fromLocalParts(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]));
  }

  const localDateTime = LOCAL_DATE_TIME_RE.exec(text);
  if (localDateTime && !EXPLICIT_TIME_ZONE_RE.test(text)) {
    return fromLocalParts(
      Number(localDateTime[1]),
      Number(localDateTime[2]),
      Number(localDateTime[3]),
      Number(localDateTime[4]),
      Number(localDateTime[5]),
      Number(localDateTime[6] || 0),
      Number((localDateTime[7] || '').padEnd(3, '0') || 0),
    );
  }

  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatLocalDate(value?: string | Date | null) {
  const date = parseLocalDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatLocalDateTime(value?: string | Date | null) {
  const date = parseLocalDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatLocalDateForFilename(date = nowLocal()) {
  const parts = getLocalParts(date);
  return [
    String(parts.year),
    String(parts.month).padStart(2, '0'),
    String(parts.day).padStart(2, '0'),
  ].join('-');
}

export const DATA_START_YEAR = 2026;
export const DATA_START_QUARTER = 2;

export function getLocalQuarterParts(date = nowLocal()) {
  const parts = getLocalParts(date);
  const year = parts.year;
  const quarter = Math.floor((parts.month - 1) / 3) + 1;
  return { year, quarter };
}

export function getDataStartDate() {
  return getLocalQuarterRangeByParts(DATA_START_YEAR, DATA_START_QUARTER).start;
}

export function getLocalQuarterStart(date = nowLocal()) {
  const { year, quarter } = getLocalQuarterParts(date);
  return getLocalQuarterRangeByParts(year, quarter).start;
}

export function getLocalQuarterLabel(date = nowLocal()) {
  const { year, quarter } = getLocalQuarterParts(date);
  return `${year} Q${quarter}`;
}

export function getLocalQuarterRange(date = nowLocal()) {
  const { year, quarter } = getLocalQuarterParts(date);
  return getLocalQuarterRangeByParts(year, quarter);
}

export function getLocalQuarterRangeByParts(year: number, quarter: number) {
  const startMonth = (quarter - 1) * 3 + 1;
  return {
    start: fromLocalParts(year, startMonth, 1),
    end: fromLocalParts(year, startMonth + 3, 1),
  };
}

export function getLocalHalfYearRange(year: number, half: 1 | 2) {
  const startMonth = half === 1 ? 1 : 7;
  return {
    start: fromLocalParts(year, startMonth, 1),
    end: fromLocalParts(year, startMonth + 6, 1),
  };
}

export function getLocalYearRange(year: number) {
  return {
    start: fromLocalParts(year, 1, 1),
    end: fromLocalParts(year + 1, 1, 1),
  };
}

export function getLocalYear(date = nowLocal()) {
  return getLocalParts(date).year;
}

export function generateRecentQuarterLabels(count = 4): { value: string; label: string }[] {
  const { year, quarter } = getLocalQuarterParts();
  const result: { value: string; label: string }[] = [];
  let y = year, q = quarter;
  for (let i = 0; i < count; i++) {
    if (y < DATA_START_YEAR || (y === DATA_START_YEAR && q < DATA_START_QUARTER)) break;
    const label = `${y} Q${q}`;
    result.push({ value: label, label });
    if (--q === 0) { q = 4; y--; }
  }
  return result;
}

export function parseQuarterLabel(label: string): { year: number; quarter: number } | null {
  const m = /^(\d{4}) Q([1-4])$/.exec(label);
  if (!m) return null;
  return { year: +m[1], quarter: +m[2] };
}

export function startOfLocalDay(date = nowLocal()) {
  const parts = getLocalParts(date);
  return fromLocalParts(parts.year, parts.month, parts.day);
}

export function addLocalDays(date: Date, days: number) {
  const parts = getLocalParts(date);
  return fromLocalParts(parts.year, parts.month, parts.day + days, parts.hour, parts.minute, parts.second, parts.millisecond);
}

export { APP_TIME_ZONE };
