import { describe, it, expect } from 'vitest';
import { PayrollService } from '../src/modules/payroll/services/payroll.service';

describe('PayrollService.proRate', () => {
  it('returns full earnings when there is no attendance summary', () => {
    expect(PayrollService.proRate(30000, 0, 0)).toBe(30000);
  });

  it('pro-rates by present days', () => {
    // 15 of 30 days present -> half salary
    expect(PayrollService.proRate(30000, 15, 30)).toBe(15000);
  });

  it('never exceeds full salary even if present > total', () => {
    expect(PayrollService.proRate(30000, 40, 30)).toBe(30000);
  });

  it('clamps negative present days to zero', () => {
    expect(PayrollService.proRate(30000, -5, 30)).toBe(0);
  });
});

describe('PayrollService.calculatePF', () => {
  it('caps basic at the 15000 PF ceiling (12% of 15000 = 1800)', () => {
    expect(PayrollService.calculatePF(100000)).toBeCloseTo(1800, 5);
  });

  it('uses 12% of 40%-basic below the ceiling', () => {
    // basic = 40% of 20000 = 8000; PF = 12% = 960
    expect(PayrollService.calculatePF(20000)).toBeCloseTo(960, 5);
  });
});

describe('PayrollService.calculateESI', () => {
  it('is 0.75% of gross under the 21000 ceiling', () => {
    expect(PayrollService.calculateESI(20000)).toBeCloseTo(150, 5);
  });

  it('is 0 above the ESI ceiling', () => {
    expect(PayrollService.calculateESI(25000)).toBe(0);
  });
});

describe('PayrollService.calculatePT', () => {
  it('applies the slabbed professional tax', () => {
    expect(PayrollService.calculatePT(4000)).toBe(0);
    expect(PayrollService.calculatePT(8000)).toBe(150);
    expect(PayrollService.calculatePT(12000)).toBe(175);
    expect(PayrollService.calculatePT(50000)).toBe(200);
  });
});

describe('PayrollService.calculateTDS', () => {
  it('is 0 below the taxable annual threshold', () => {
    // 20000/mo -> 240000/yr, below 250000 -> no tax
    expect(PayrollService.calculateTDS(20000)).toBe(0);
  });

  it('applies 5% slab between 2.5L and 5L', () => {
    // 30000/mo -> 360000/yr; tax = (360000-250000)*5% = 5500/yr -> 458.33/mo
    // (engine rounds monthly TDS to 2dp)
    expect(PayrollService.calculateTDS(30000)).toBeCloseTo(5500 / 12, 2);
  });

  it('applies the 20% slab correctly', () => {
    // 70000/mo -> 840000/yr; tax = 12500 + (840000-500000)*20% = 80500/yr
    expect(PayrollService.calculateTDS(70000)).toBeCloseTo(80500 / 12, 2);
  });
});
