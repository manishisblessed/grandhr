import { describe, it, expect } from 'vitest';
import { applyPayrollEdit, payrollBreakdown, payrollShape } from '../src/utils/payrollMath';

// What "Generate payroll" stores: baseSalary is gross (allowances inside it),
// deductions is the total (PF/ESI/PT/TDS inside it), tax mirrors tds.
const generated = {
  baseSalary: 52000,
  allowances: 10000,
  deductions: 4500, // 1800 PF + 200 PT + 2000 TDS + 500 other
  pf: 1800,
  esi: 0,
  pt: 200,
  tds: 2000,
  tax: 2000,
  netSalary: 47500,
};

// What POST /api/payroll stores: every component separately.
const handTyped = {
  baseSalary: 30000,
  allowances: 5000,
  deductions: 1000,
  tax: 2000,
  pf: 0,
  esi: 0,
  pt: 0,
  tds: 0,
  netSalary: 32000,
};

describe('payroll breakdown (each amount counted once)', () => {
  it('reads a generated row on a gross basis', () => {
    const b = payrollBreakdown(generated);
    expect(b.shape).toBe('gross');
    expect(b.gross).toBe(52000); // not 62000: allowances are already inside
    expect(b.totalDeductions).toBe(4500); // not 10300: PF/PT/TDS are already inside
    expect(b.otherDeductions).toBe(500);
    expect(b.incomeTax).toBe(0); // tax is a copy of TDS here
    expect(b.net).toBe(47500);
    expect(b.balanced).toBe(true);
  });

  it('reads a hand-typed row item by item', () => {
    const b = payrollBreakdown(handTyped);
    expect(b.shape).toBe('itemised');
    expect(b.gross).toBe(35000);
    expect(b.incomeTax).toBe(2000);
    expect(b.otherDeductions).toBe(1000);
    expect(b.totalDeductions).toBe(3000);
    expect(b.balanced).toBe(true);
  });

  it('treats Decimal-like strings and missing columns as amounts', () => {
    const b = payrollBreakdown({ baseSalary: '50000.00', netSalary: '50000.00' });
    expect(b.gross).toBe(50000);
    expect(b.totalDeductions).toBe(0);
    expect(b.balanced).toBe(true);
  });

  it('flags a generated row whose net pay no longer matches its breakdown', () => {
    // What the old edit path wrote: net + allowances − PF − PT − 2×TDS.
    const corrupted = { ...generated, netSalary: 47500 + 10000 - 1800 - 200 - 4000 };
    expect(payrollShape(corrupted)).toBe('gross');
    expect(payrollBreakdown(corrupted).balanced).toBe(false);
  });
});

describe('payroll edits keep the row consistent', () => {
  it('a status-only save that resends the same figures changes nothing', () => {
    expect(
      applyPayrollEdit(generated, { baseSalary: 52000, allowances: 10000, deductions: 4500, tax: 2000 }),
    ).toBeNull();
    expect(applyPayrollEdit(generated, {})).toBeNull();
  });

  it('a generated row: net = gross − total deductions', () => {
    expect(applyPayrollEdit(generated, { deductions: 5000 })).toEqual({ deductions: 5000, netSalary: 47000 });
    expect(applyPayrollEdit(generated, { baseSalary: 53000 })).toEqual({ baseSalary: 53000, netSalary: 48500 });
    // Allowances sit inside gross: editing the figure alone doesn't pay more.
    expect(applyPayrollEdit(generated, { allowances: 12000 })).toEqual({ allowances: 12000, netSalary: 47500 });
  });

  it('a generated row: a statutory line moves the total with it, and tax follows TDS', () => {
    expect(applyPayrollEdit(generated, { pf: 2000 })).toEqual({ pf: 2000, deductions: 4700, netSalary: 47300 });
    expect(applyPayrollEdit(generated, { tds: 2500 })).toEqual({
      deductions: 5000,
      tds: 2500,
      tax: 2500,
      netSalary: 47000,
    });
  });

  it('a hand-typed row keeps the itemised formula', () => {
    expect(applyPayrollEdit(handTyped, { tax: 2500 })).toEqual({ tax: 2500, netSalary: 31500 });
    expect(applyPayrollEdit(handTyped, { allowances: 6000 })).toEqual({ allowances: 6000, netSalary: 33000 });
  });

  it('ignores values that are not numbers', () => {
    expect(applyPayrollEdit(generated, { deductions: Number.NaN })).toBeNull();
  });
});
