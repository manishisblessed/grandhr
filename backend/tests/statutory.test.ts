import { describe, it, expect } from 'vitest';
import {
  DEFAULT_STATUTORY_CONFIG,
  NEW_REGIME_SLABS,
  PT_STATE_PRESETS,
  computeEsi,
  computePf,
  computePt,
  computeTds,
  normalizeStatutoryConfig,
  slabTax,
} from '../src/services/statutory.service';

describe('statutory defaults match legacy behaviour', () => {
  it('PF: 12% of basic (40% of gross) capped at the 15k ceiling', () => {
    expect(computePf(100000, DEFAULT_STATUTORY_CONFIG)).toBeCloseTo(1800, 2);
    expect(computePf(20000, DEFAULT_STATUTORY_CONFIG)).toBeCloseTo(960, 2);
    expect(computePf(0, DEFAULT_STATUTORY_CONFIG)).toBe(0);
  });

  it('ESI: 0.75% of gross up to 21k, zero above', () => {
    expect(computeEsi(20000, DEFAULT_STATUTORY_CONFIG)).toBeCloseTo(150, 2);
    expect(computeEsi(22000, DEFAULT_STATUTORY_CONFIG)).toBe(0);
  });

  it('PT: legacy slabs', () => {
    expect(computePt(4000, DEFAULT_STATUTORY_CONFIG)).toBe(0);
    expect(computePt(8000, DEFAULT_STATUTORY_CONFIG)).toBe(150);
    expect(computePt(12000, DEFAULT_STATUTORY_CONFIG)).toBe(175);
    expect(computePt(50000, DEFAULT_STATUTORY_CONFIG)).toBe(200);
  });

  it('TDS: legacy old-regime math (no std deduction, no cess)', () => {
    // 50k/month = 6L/year → 12500 + 1L×20% = 32,500 → 2708.33/month
    expect(computeTds(50000, DEFAULT_STATUTORY_CONFIG)).toBeCloseTo(2708.33, 2);
    expect(computeTds(20000, DEFAULT_STATUTORY_CONFIG)).toBeCloseTo((240000 - 250000 <= 0 ? 0 : NaN) || 0, 2);
  });
});

describe('configurable statutory engine', () => {
  const newRegime = normalizeStatutoryConfig({
    tds: {
      regime: 'NEW',
      slabs: NEW_REGIME_SLABS,
      standardDeduction: 75000,
      rebateLimit: 1200000,
      cessRate: 0.04,
    },
  });

  it('new regime: income within the rebate limit pays zero TDS', () => {
    // 1L/month = 12L/year − 75k std = 11.25L taxable ≤ 12L rebate → 0
    expect(computeTds(100000, newRegime)).toBe(0);
  });

  it('new regime: slabs + cess above the rebate limit', () => {
    // 2L/month = 24L/year − 75k = 23.25L taxable
    // 0 + 20k + 40k + 60k + 80k + (23.25L−20L)×25% = 281,250 → ×1.04 /12 = 24,375
    expect(computeTds(200000, newRegime)).toBeCloseTo(24375, 2);
  });

  it('slabTax is progressive', () => {
    expect(slabTax(0, NEW_REGIME_SLABS)).toBe(0);
    expect(slabTax(400000, NEW_REGIME_SLABS)).toBe(0);
    expect(slabTax(800000, NEW_REGIME_SLABS)).toBeCloseTo(20000, 2);
  });

  it('PT state presets apply (Karnataka)', () => {
    const cfg = normalizeStatutoryConfig({ pt: { state: 'KA', slabs: PT_STATE_PRESETS.KA.slabs } });
    expect(computePt(20000, cfg)).toBe(0);
    expect(computePt(30000, cfg)).toBe(200);
  });

  it('disabling a component zeroes it', () => {
    const cfg = normalizeStatutoryConfig({ pf: { enabled: false }, esi: { enabled: false } });
    expect(computePf(50000, cfg)).toBe(0);
    expect(computeEsi(15000, cfg)).toBe(0);
  });

  it('normalize falls back to defaults on junk input', () => {
    const cfg = normalizeStatutoryConfig({ pf: { employeeRate: -3 }, pt: { slabs: 'nope' }, tds: { regime: 'WEIRD' } });
    expect(cfg.pf.employeeRate).toBe(DEFAULT_STATUTORY_CONFIG.pf.employeeRate);
    expect(cfg.pt.slabs).toEqual(DEFAULT_STATUTORY_CONFIG.pt.slabs);
    expect(cfg.tds.regime).toBe('OLD');
  });

  it('custom PF ceiling and rate are honoured', () => {
    const cfg = normalizeStatutoryConfig({ pf: { employeeRate: 0.1, basicPercent: 0.5, wageCeiling: 20000 } });
    // gross 50k → basic 25k capped 20k → 10% = 2000
    expect(computePf(50000, cfg)).toBeCloseTo(2000, 2);
  });
});
