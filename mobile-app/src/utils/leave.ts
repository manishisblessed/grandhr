import type { LeaveBalance, LeaveBalanceResponse, LeaveType } from '../types';

const ORDER: LeaveType[] = [
  'CASUAL_LEAVE',
  'SICK_LEAVE',
  'EARNED_LEAVE',
  'COMP_OFF',
  'MATERNITY_LEAVE',
  'PATERNITY_LEAVE',
  'LOP',
];

/** Event-based or unpaid types that would inflate an "available days" total. */
const NOT_IN_TOTAL: LeaveType[] = ['MATERNITY_LEAVE', 'PATERNITY_LEAVE', 'LOP'];

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);

/**
 * GET /leaves/balance sends `{ balances: { CASUAL_LEAVE: { total, used,
 * remaining }, … } }`. Turn it into a list in a stable order, dropping types
 * the company doesn't grant (nothing entitled and nothing taken, e.g. LOP).
 * `accrued` carries the server's total (accrued + carried forward).
 */
export function toLeaveBalances(payload: LeaveBalanceResponse | null | undefined): LeaveBalance[] {
  const map = payload?.balances;
  if (!map || typeof map !== 'object') return [];
  return (Object.keys(map) as LeaveType[])
    .map((leaveType) => {
      const b = map[leaveType];
      return {
        leaveType,
        accrued: num(b?.total),
        used: num(b?.used),
        balance: num(b?.remaining),
        carryForward: 0,
      };
    })
    .filter((b) => b.accrued > 0 || b.used > 0)
    .sort((a, b) => {
      const ia = ORDER.indexOf(a.leaveType);
      const ib = ORDER.indexOf(b.leaveType);
      return (ia < 0 ? ORDER.length : ia) - (ib < 0 ? ORDER.length : ib);
    });
}

/** Days still available and days granted across everyday leave types. */
export function leaveTotals(balances: LeaveBalance[]): { remaining: number; entitled: number } {
  const counted = balances.filter((b) => !NOT_IN_TOTAL.includes(b.leaveType));
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    remaining: round(counted.reduce((s, b) => s + b.balance, 0)),
    entitled: round(counted.reduce((s, b) => s + b.accrued + (b.carryForward || 0), 0)),
  };
}
