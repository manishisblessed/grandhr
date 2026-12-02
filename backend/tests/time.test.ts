import { describe, it, expect } from 'vitest';
import {
  startOfDayInTz,
  dayWindowInTz,
  shiftInstant,
  monthWindowInTz,
  daysInMonth,
  weekdayInTz,
  dateOnlyKeyInTz,
} from '../src/utils/time';

const IST = 'Asia/Kolkata';
const NY = 'America/New_York';

describe('time utils (timezone day math)', () => {
  it('finds IST local midnight for an instant that is the previous day in UTC', () => {
    // 2026-01-05 20:00 UTC == 2026-01-06 01:30 IST → the IST day is Jan 6,
    // whose local midnight is Jan 5 18:30 UTC.
    const punch = new Date('2026-01-05T20:00:00Z');
    expect(startOfDayInTz(punch, IST).toISOString()).toBe('2026-01-05T18:30:00.000Z');
  });

  it('builds a half-open IST day window that contains both key styles', () => {
    const punch = new Date('2026-01-06T04:00:00Z'); // 09:30 IST on Jan 6
    const w = dayWindowInTz(punch, IST);
    expect(w.start.toISOString()).toBe('2026-01-05T18:30:00.000Z');
    expect(w.end.toISOString()).toBe('2026-01-06T18:30:00.000Z');
    // A legacy row keyed at UTC midnight of the same local day still falls inside.
    expect(new Date('2026-01-06T00:00:00Z') >= w.start).toBe(true);
    expect(new Date('2026-01-06T00:00:00Z') < w.end).toBe(true);
  });

  it('anchors a 09:00 IST shift at 03:30 UTC on the punch day', () => {
    const punch = new Date('2026-01-06T04:10:00Z'); // 09:40 IST
    expect(shiftInstant(punch, '09:00', IST).toISOString()).toBe('2026-01-06T03:30:00.000Z');
  });

  it('computes month windows in the company zone', () => {
    const w = monthWindowInTz(2026, 1, IST);
    expect(w.start.toISOString()).toBe('2025-12-31T18:30:00.000Z');
    expect(w.end.toISOString()).toBe('2026-01-31T18:30:00.000Z');
  });

  it('knows calendar month lengths, leap years included', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it('reads the weekday in the target zone, not the server zone', () => {
    // 2026-01-03 23:00 UTC is Saturday in UTC but already Sunday 04:30 in IST.
    const instant = new Date('2026-01-03T23:00:00Z');
    expect(weekdayInTz(instant, IST)).toBe(0); // Sunday
    expect(weekdayInTz(instant, 'UTC')).toBe(6); // Saturday
  });

  it('treats a date-only string as that calendar date in the company zone', () => {
    // "2026-01-05" must mean Jan 5 locally — east and west of UTC alike.
    expect(dateOnlyKeyInTz('2026-01-05', IST).toISOString()).toBe('2026-01-04T18:30:00.000Z');
    expect(dateOnlyKeyInTz('2026-01-05', NY).toISOString()).toBe('2026-01-05T05:00:00.000Z');
  });

  it('handles DST transitions without drifting the window', () => {
    // US DST starts 2026-03-08: the New York local day is 23 hours long.
    const w = dayWindowInTz(new Date('2026-03-08T12:00:00Z'), NY);
    expect(w.start.toISOString()).toBe('2026-03-08T05:00:00.000Z'); // EST midnight
    expect(w.end.toISOString()).toBe('2026-03-09T04:00:00.000Z'); // EDT midnight
  });
});
