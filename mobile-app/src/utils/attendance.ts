import type { Attendance } from '../types';
import { parseLocalIsoDate, toLocalIsoDate } from './formatters';

/** Statuses that count as a day at work (same rule as the web dashboards). */
export const PRESENT_STATUSES: ReadonlyArray<Attendance['status']> = ['PRESENT', 'LATE', 'HALF_DAY'];

export const isPresent = (r: Pick<Attendance, 'status'>) => PRESENT_STATUSES.includes(r.status);

function shiftIsoDate(iso: string, days: number): string {
  const d = parseLocalIsoDate(iso);
  d.setDate(d.getDate() + days);
  return toLocalIsoDate(d);
}

/**
 * Params for GET /attendance/my-attendance covering the local calendar days
 * fromIso..toIso. The server reads date-only params as UTC midnight while
 * rows are keyed at company-local midnight (IST midnight is 18:30 UTC the day
 * before), so the range is padded a day each side; trim the result with
 * `onLocalDays`.
 */
export function attendanceQuery(fromIso: string, toIso: string, limit = 45) {
  return { startDate: shiftIsoDate(fromIso, -1), endDate: shiftIsoDate(toIso, 1), limit };
}

/** The records whose local calendar day falls within fromIso..toIso, newest first. */
export function onLocalDays(records: Attendance[], fromIso: string, toIso: string): Attendance[] {
  return records
    .filter((r) => {
      const day = toLocalIsoDate(new Date(r.date));
      return day >= fromIso && day <= toIso;
    })
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

/** 'YYYY-MM-DD' of the first day of the month containing `now` (local). */
export function monthStartIso(now: Date = new Date()): string {
  return toLocalIsoDate(new Date(now.getFullYear(), now.getMonth(), 1));
}
