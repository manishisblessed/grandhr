/**
 * Gross, each deduction and net pay of a payroll row, counted once each.
 * Mirrors backend/src/utils/payrollMath.ts — keep the two in step.
 *
 * Rows made by "Generate payroll" are on a gross basis: baseSalary is gross
 * pay (allowances already inside it), deductions is the total (PF / ESI /
 * PT / TDS already inside it) and tax is a copy of TDS. Rows typed in by
 * hand list every component separately. Adding the columns up without
 * knowing which kind a row is counts allowances and statutory lines twice.
 */

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n) => Math.round(n * 100) / 100;
const TOLERANCE = 0.05;

export function payrollBreakdown(p = {}) {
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

  let shape;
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

/** Deduction lines worth showing (non-zero), in payslip order. */
export function deductionLines(b) {
  return [
    ['Provident Fund (PF)', b.pf],
    ['ESI', b.esi],
    ['Professional tax (PT)', b.pt],
    ['TDS', b.tds],
    ['Income tax', b.incomeTax],
    ['Other deductions', b.otherDeductions],
  ].filter(([, amount]) => amount > 0);
}
