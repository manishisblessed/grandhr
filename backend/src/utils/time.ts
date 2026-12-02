/**
 * Timezone-aware day math. A company's "calendar day" (attendance bucketing,
 * shift times, late detection) is defined in its own IANA timezone, never in
 * the server's local time — a UTC host must not shift IST days by 5.5 hours.
 *
 * Pure Intl implementation: no extra dependency, works for any IANA zone.
 */

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

interface WallClock {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let dtf = dtfCache.get(tz);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    dtfCache.set(tz, dtf);
  }
  return dtf;
}

/** The wall-clock reading of a UTC instant in the given zone. */
export function wallClockInTz(date: Date, tz: string): WallClock {
  const parts = formatter(tz).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    // Intl prints midnight as "24" in some environments.
    hour: get('hour') % 24,
    minute: get('minute'),
    second: get('second'),
  };
}

/**
 * The UTC instant at which the given wall-clock time occurs in the zone.
 * Two-pass fixed-point handles DST transitions; zones without DST (IST)
 * resolve in the first pass.
 */
export function zonedTimeToUtc(wall: Omit<WallClock, 'second'> & { second?: number }, tz: string): Date {
  const asUtcMs = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second ?? 0);
  let guess = new Date(asUtcMs);
  for (let i = 0; i < 2; i++) {
    const seen = wallClockInTz(guess, tz);
    const seenMs = Date.UTC(seen.year, seen.month - 1, seen.day, seen.hour, seen.minute, seen.second);
    const diff = asUtcMs - seenMs;
    if (diff === 0) break;
    guess = new Date(guess.getTime() + diff);
  }
  return guess;
}

/** The UTC instant of local midnight of the zone-local day containing `date`. */
export function startOfDayInTz(date: Date, tz: string): Date {
  const wall = wallClockInTz(date, tz);
  return zonedTimeToUtc({ year: wall.year, month: wall.month, day: wall.day, hour: 0, minute: 0 }, tz);
}

/**
 * Half-open UTC window [start, end) covering the zone-local calendar day that
 * contains `date`. Use with `{ gte: start, lt: end }` so rows stored at any
 * instant within the local day are matched.
 */
export function dayWindowInTz(date: Date, tz: string): { start: Date; end: Date } {
  const start = startOfDayInTz(date, tz);
  // Local days are not always 24h (DST); derive the end from the next local day.
  const end = startOfDayInTz(new Date(start.getTime() + 36 * 3600 * 1000), tz);
  return { start, end };
}

/**
 * The UTC instant of a "HH:mm" wall-clock time on the zone-local day that
 * contains `baseDate`. Used to anchor shift start/end for late detection.
 */
export function shiftInstant(baseDate: Date, hhmm: string, tz: string): Date {
  const [hour, minute] = hhmm.split(':').map(Number);
  const wall = wallClockInTz(baseDate, tz);
  return zonedTimeToUtc(
    { year: wall.year, month: wall.month, day: wall.day, hour: hour || 0, minute: minute || 0 },
    tz,
  );
}

/** Half-open UTC window covering a zone-local calendar month. */
export function monthWindowInTz(year: number, month: number, tz: string): { start: Date; end: Date } {
  const start = zonedTimeToUtc({ year, month, day: 1, hour: 0, minute: 0 }, tz);
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  const end = zonedTimeToUtc({ year: next.year, month: next.month, day: 1, hour: 0, minute: 0 }, tz);
  return { start, end };
}

/** Number of calendar days in a month (month is 1-12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Canonical attendance-row key for a date input. A date-only string
 * ("2026-01-05") means that calendar date in the company's zone; anything
 * else is resolved to the zone-local day containing the instant.
 */
export function dateOnlyKeyInTz(input: string | Date, tz: string): Date {
  if (typeof input === 'string') {
    const m = input.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      return zonedTimeToUtc({ year: +m[1], month: +m[2], day: +m[3], hour: 0, minute: 0 }, tz);
    }
    return startOfDayInTz(new Date(input), tz);
  }
  return startOfDayInTz(input, tz);
}

/**
 * Query-string date range (`?startDate=2026-12-01&endDate=2026-12-31`) as a
 * half-open UTC window over company-local days, both ends inclusive. A
 * date-only value means that calendar day in the zone; a full timestamp means
 * the zone-local day containing it. Either bound may be omitted. Returns null
 * when a bound is present but is not a usable date.
 *
 * Rows are keyed at local midnight (IST midnight is 18:30 UTC the day
 * before), so reading "2026-12-01" as UTC midnight would drop the 1st's row
 * and pull in the day after the end date's.
 */
export function dateRangeInTz(
  from: unknown,
  to: unknown,
  tz: string,
): { gte?: Date; lt?: Date } | null {
  const parse = (v: unknown): Date | undefined | null => {
    if (v === undefined || v === '') return undefined;
    if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) return null;
    return dateOnlyKeyInTz(v, tz);
  };
  const start = parse(from);
  const end = parse(to);
  if (start === null || end === null) return null;
  const range: { gte?: Date; lt?: Date } = {};
  if (start) range.gte = start;
  if (end) range.lt = dayWindowInTz(end, tz).end;
  return range;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Day of week (0 = Sunday … 6 = Saturday) of the instant in the given zone. */
export function weekdayInTz(date: Date, tz: string): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(date);
  return WEEKDAYS.indexOf(name);
}
