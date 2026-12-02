/**
 * How a payroll row's money columns fit together.
 *
 * Rows made by the payroll engine (PayrollService.calculatePayroll, i.e.
 * "Generate payroll") are on a GROSS basis:
 *   baseSalary = gross pay for the month after attendance pro-rating
 *                (salary + allowance components)
 *   allowances = the allowance components, already inside baseSalary
 *   deductions = TOTAL deductions, PF / ESI / PT / TDS included
 *   tax        = a copy of tds
 *   netSalary  = baseSalary − deductions
 *
 * Rows typed in by hand (POST /api/payroll) are ITEMISED:
 *   netSalary  = baseSalary + allowances − deductions − tax − pf − esi − pt − tds
 *
 * Anything that shows a breakdown or edits a row has to know which kind it
 * has: reading a gross row as itemised counts allowances twice and the
 * statutory deductions twice (and, on edit, rewrites net pay with that).
 */
import { toNumber } from '../lib/prisma';

type Money = Parameters<typeof toNumber>[0];

export type PayrollShape = 'gross' | 'itemised';

export interface PayrollMoney {
  baseSalary: Money;
  allowances?: Money;
  deductions?: Money;
  pf?: Money;
  esi?: Money;
  pt?: Money;
  tds?: Money;
  tax?: Money;
  netSalary: Money;
}

export interface PayrollBreakdown {
  shape: PayrollShape;
  gross: number;
  allowances: number;
  pf: number;
  esi: number;
  pt: number;
  tds: number;
  /** Income tax kept apart from TDS (itemised rows only). */
  incomeTax: number;
  /** Everything that isn't PF / ESI / PT / TDS / income tax. */
  otherDeductions: number;
  totalDeductions: number;
  net: number;
  /** gross − totalDeductions equals the stored net pay. */
  balanced: boolean;
}

export type PayrollMoneyEdit = Partial<
  Record<'baseSalary' | 'allowances' | 'deductions' | 'pf' | 'esi' | 'pt' | 'tds' | 'tax', number>
>;

const round2 = (n: number) => Math.round(n * 100) / 100;
/** Amounts are stored to the paisa; allow for float noise only. */
const TOLERANCE = 0.05;

const MONEY_FIELDS = ['baseSalary', 'allowances', 'deductions', 'pf', 'esi', 'pt', 'tds', 'tax'] as const;

function amounts(p: PayrollMoney) {
  return {
    baseSalary: toNumber(p.baseSalary),
    allowances: toNumber(p.allowances),
    deductions: toNumber(p.deductions),
    pf: toNumber(p.pf),
    esi: toNumber(p.esi),
    pt: toNumber(p.pt),
    tds: toNumber(p.tds),
    tax: toNumber(p.tax),
    netSalary: toNumber(p.netSalary),
  };
}

export function payrollShape(p: PayrollMoney): PayrollShape {
  const a = amounts(p);
  const statutory = a.pf + a.esi + a.pt + a.tds;
  // The engine folds PF / ESI / PT / TDS into `deductions`; a hand-typed row
  // keeps them apart. This also holds for a gross row whose net pay was
  // later corrupted, so the breakdown can flag it instead of hiding it.
  if (statutory > 0) return a.deductions + TOLERANCE >= statutory ? 'gross' : 'itemised';
  const grossGap = Math.abs(a.baseSalary - a.deductions - a.netSalary);
  const itemisedGap = Math.abs(a.baseSalary + a.allowances - a.deductions - a.tax - a.netSalary);
  return grossGap <= itemisedGap ? 'gross' : 'itemised';
}

/** Gross, each deduction and net pay of a row, counted once each. */
export function payrollBreakdown(p: PayrollMoney): PayrollBreakdown {
  const a = amounts(p);
  const shape = payrollShape(p);
  const statutory = a.pf + a.esi + a.pt + a.tds;
  const gross = shape === 'gross' ? a.baseSalary : a.baseSalary + a.allowances;
  const incomeTax = shape === 'gross' ? 0 : a.tax;
  const otherDeductions = shape === 'gross' ? Math.max(0, a.deductions - statutory) : a.deductions;
  const totalDeductions = shape === 'gross' ? a.deductions : a.deductions + a.tax + statutory;
  return {
    shape,
    gross: round2(gross),
    allowances: round2(a.allowances),
    pf: round2(a.pf),
    esi: round2(a.esi),
    pt: round2(a.pt),
    tds: round2(a.tds),
    incomeTax: round2(incomeTax),
    otherDeductions: round2(otherDeductions),
    totalDeductions: round2(totalDeductions),
    net: round2(a.netSalary),
    balanced: Math.abs(gross - totalDeductions - a.netSalary) <= TOLERANCE,
  };
}

/**
 * Apply an edit to a row's amounts in the row's own shape. Returns the new
 * amounts plus netSalary, or null when no amount actually changes (a
 * status-only save that resends the same figures must not touch net pay).
 *
 * Gross rows: `deductions` is the total, so moving a statutory line moves the
 * total with it (unless the total itself was edited), and `tax` follows `tds`.
 */
export function applyPayrollEdit(previous: PayrollMoney, edit: PayrollMoneyEdit): Record<string, number> | null {
  const prev = amounts(previous);
  const changed = MONEY_FIELDS.filter(
    (f) => edit[f] !== undefined && Number.isFinite(edit[f]) && Math.abs(round2(edit[f]!) - prev[f]) > 0.005,
  );
  if (changed.length === 0) return null;

  const next = { ...prev };
  for (const f of changed) next[f] = round2(edit[f]!);

  let net: number;
  if (payrollShape(previous) === 'gross') {
    if (!changed.includes('deductions')) {
      next.deductions = round2(
        prev.deductions + (next.pf - prev.pf) + (next.esi - prev.esi) + (next.pt - prev.pt) + (next.tds - prev.tds),
      );
    }
    if (changed.includes('tds') && !changed.includes('tax')) next.tax = next.tds;
    net = next.baseSalary - next.deductions;
  } else {
    net = next.baseSalary + next.allowances - next.deductions - next.tax - next.pf - next.esi - next.pt - next.tds;
  }

  const update: Record<string, number> = {};
  for (const f of MONEY_FIELDS) if (next[f] !== prev[f]) update[f] = next[f];
  update.netSalary = round2(net);
  return update;
}
