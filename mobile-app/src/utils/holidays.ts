import type { Holiday } from '../types';
import { parseLocalIsoDate } from './formatters';

export interface HolidayEntry {
  id: string;
  name: string;
  /** 'YYYY-MM-DD' in the year being shown. */
  iso: string;
  /** 0 = January. */
  month: number;
  day: number;
  /** 0 = Sunday. */
  weekday: number;
  isRecurring: boolean;
  isPast: boolean;
  isToday: boolean;
  isWeekend: boolean;
}

export interface HolidayCalendar {
  year: number;
  entries: HolidayEntry[];
  /** Entries grouped by month, in date order; months without holidays are left out. */
  months: { month: number; entries: HolidayEntry[] }[];
  /** First holiday today or later (null when none are left in this year). */
  next: HolidayEntry | null;
  daysUntilNext: number | null;
  /** Holidays today or later. */
  remaining: number;
}

const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const pad = (n: number) => String(n).padStart(2, '0');

export function daysBetween(fromIso: string, toIso: string): number {
  const ms = parseLocalIsoDate(toIso).getTime() - parseLocalIsoDate(fromIso).getTime();
  return Math.round(ms / 86_400_000); // round: DST days are 23h/25h
}

/**
 * Lay out a year's holidays. Holiday dates are calendar days stored at UTC
 * midnight, so the day is the first 10 characters of the ISO string (the web
 * reads them the same way). Holidays marked "repeats every year" move into
 * `year` from the year they were entered onward (29 Feb becomes 28 Feb in
 * other years). The same name on the same day shows once.
 */
export function buildHolidayCalendar(holidays: Holiday[], year: number, todayIso: string): HolidayCalendar {
  const seen = new Set<string>();
  const entries: HolidayEntry[] = [];

  for (const h of holidays) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(h?.date ?? ''));
    if (!m) continue;
    const enteredYear = Number(m[1]);
    const month = Number(m[2]);
    let day = Number(m[3]);
    if (enteredYear !== year) {
      if (!h.isRecurring || enteredYear > year) continue;
      if (month === 2 && day === 29 && !isLeapYear(year)) day = 28;
    }
    const name = String(h.name ?? '').trim() || 'Holiday';
    const iso = `${year}-${pad(month)}-${pad(day)}`;
    const key = `${iso}|${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const weekday = parseLocalIsoDate(iso).getDay();
    entries.push({
      id: h.id,
      name,
      iso,
      month: month - 1,
      day,
      weekday,
      isRecurring: !!h.isRecurring,
      isPast: iso < todayIso,
      isToday: iso === todayIso,
      isWeekend: weekday === 0 || weekday === 6,
    });
  }

  entries.sort((a, b) => (a.iso === b.iso ? a.name.localeCompare(b.name) : a.iso < b.iso ? -1 : 1));

  const months: HolidayCalendar['months'] = [];
  for (const e of entries) {
    const last = months[months.length - 1];
    if (last && last.month === e.month) last.entries.push(e);
    else months.push({ month: e.month, entries: [e] });
  }

  const next = entries.find((e) => e.iso >= todayIso) ?? null;
  return {
    year,
    entries,
    months,
    next,
    daysUntilNext: next ? daysBetween(todayIso, next.iso) : null,
    remaining: entries.filter((e) => e.iso >= todayIso).length,
  };
}

/** 'Today' / 'Tomorrow' / 'In 5 days'. */
export function untilLabel(days: number): string {
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}
