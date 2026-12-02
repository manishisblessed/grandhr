/**
 * Gross, each deduction and net pay of a payroll row, counted once each.
 * Mirrors backend/src/utils/payrollMath.ts — keep the two in step.
 *
 * Rows made by "Generate payroll" are on a gross basis: baseSalary is gross
 * pay (allowances already inside it), deductions is the total (PF / ESI /
 * PT / TDS already inside it) and tax is a copy of TDS. Rows typed in by
 * hand list every component separately. Adding the columns up without
 * knowing which kind a row is counts allowances and statutory lines twice.
 *
 * Pure (no React Native imports) so it can be checked under Node.
 */

export type PayrollShape = 'gross' | 'itemised';

export interface PayrollAmounts {
  baseSalary?: number | string | null;
  allowances?: number | string | null;
  deductions?: number | string | null;
  pf?: number | string | null;
  esi?: number | string | null;
  pt?: number | string | null;
  tds?: number | string | null;
  tax?: number | string | null;
  netSalary?: number | string | null;
}

export interface PayrollBreakdown {
  shape: PayrollShape;
  base: number;
  gross: number;
  allowances: number;
  pf: number;
  esi: number;
  pt: number;
  tds: number;
  incomeTax: number;
  otherDeductions: number;
  totalDeductions: number;
  net: number;
  /** gross − totalDeductions equals the stored net pay. */
  balanced: boolean;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const TOLERANCE = 0.05;

export function payrollBreakdown(p: PayrollAmounts): PayrollBreakdown {
  const base = num(p.baseSalary);
  const allowances = num(p.allowances);
  const deductions = num(p.deductions);
  const pf = num(p.pf);
  const esi = num(p.esi);
  const pt = num(p.pt);
  const tds = num(p.tds);
  const tax = num(p.tax);
  const net = num(p.netSalary);
  const statutory = pf + esi + pt + tds;

  let shape: PayrollShape;
  if (statutory > 0) shape = deductions + TOLERANCE >= statutory ? 'gross' : 'itemised';
  else {
    const grossGap = Math.abs(base - deductions - net);
    const itemisedGap = Math.abs(base + allowances - deductions - tax - net);
    shape = grossGap <= itemisedGap ? 'gross' : 'itemised';
  }

  const gross = shape === 'gross' ? base : base + allowances;
  const incomeTax = shape === 'gross' ? 0 : tax;
  const otherDeductions = shape === 'gross' ? Math.max(0, deductions - statutory) : deductions;
  const totalDeductions = shape === 'gross' ? deductions : deductions + tax + statutory;

  return {
    shape,
    base: round2(base),
    gross: round2(gross),
    allowances: round2(allowances),
    pf: round2(pf),
    esi: round2(esi),
    pt: round2(pt),
    tds: round2(tds),
    incomeTax: round2(incomeTax),
    otherDeductions: round2(otherDeductions),
    totalDeductions: round2(totalDeductions),
    net: round2(net),
    balanced: Math.abs(gross - totalDeductions - net) <= TOLERANCE,
  };
}

/** Non-zero deduction lines in payslip order. */
export function deductionLines(b: PayrollBreakdown): { label: string; amount: number }[] {
  return [
    { label: 'Provident Fund (PF)', amount: b.pf },
    { label: 'ESI', amount: b.esi },
    { label: 'Professional tax (PT)', amount: b.pt },
    { label: 'TDS', amount: b.tds },
    { label: 'Income tax', amount: b.incomeTax },
    { label: 'Other deductions', amount: b.otherDeductions },
  ].filter((l) => l.amount > 0);
}

export interface PayrollTotals {
  count: number;
  gross: number;
  deductions: number;
  net: number;
  paid: number;
  locked: number;
  /** Rows whose amounts don't add up to their net pay. */
  unbalanced: number;
}

/** Month totals for the HR payroll screen. */
export function payrollTotals(
  rows: (PayrollAmounts & { status?: string | null; isLocked?: boolean | null })[],
): PayrollTotals {
  const t: PayrollTotals = { count: rows.length, gross: 0, deductions: 0, net: 0, paid: 0, locked: 0, unbalanced: 0 };
  for (const row of rows) {
    const b = payrollBreakdown(row);
    t.gross += b.gross;
    t.deductions += b.totalDeductions;
    t.net += b.net;
    if (row.status === 'PAID') t.paid += 1;
    if (row.isLocked) t.locked += 1;
    if (!b.balanced) t.unbalanced += 1;
  }
  t.gross = round2(t.gross);
  t.deductions = round2(t.deductions);
  t.net = round2(t.net);
  return t;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** 'March 2026' ('Mar 2026' when short). */
export function monthLabel(m: { month: number; year: number }, short = false): string {
  const name = MONTH_NAMES[Math.max(0, Math.min(11, m.month - 1))];
  return `${short ? name.slice(0, 3) : name} ${m.year}`;
}

/** "Generated 12 payslips. Skipped 2: 1 locked, 1 with no salary set." */
export function generateSummary(generated: number, skipped: { reason?: string | null }[]): string {
  const head = `Generated ${generated} payslip${generated === 1 ? '' : 's'}.`;
  if (!skipped.length) return head;
  const locked = skipped.filter((s) => /locked/i.test(s.reason || '')).length;
  const noSalary = skipped.filter((s) => /no salary/i.test(s.reason || '')).length;
  const other = skipped.length - locked - noSalary;
  const parts = [
    locked ? `${locked} locked` : '',
    noSalary ? `${noSalary} with no salary set` : '',
    other ? `${other} failed` : '',
  ].filter(Boolean);
  return `${head} Skipped ${skipped.length}: ${parts.join(', ')}.`;
}

/** Which theme colour a payroll status badge uses. */
export function payrollStatusTone(status?: string | null): 'success' | 'info' | 'warning' | 'error' {
  if (status === 'PAID') return 'success';
  if (status === 'PROCESSED') return 'info';
  if (status === 'CANCELLED') return 'error';
  return 'warning';
}

/** Step a { month (1-12), year } by whole months. */
export function shiftMonth(m: { month: number; year: number }, delta: number): { month: number; year: number } {
  const index = m.year * 12 + (m.month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Whether { month, year } is after the month containing `now`. */
export function isFutureMonth(m: { month: number; year: number }, now: Date = new Date()): boolean {
  return m.year * 12 + m.month > now.getFullYear() * 12 + now.getMonth() + 1;
}
