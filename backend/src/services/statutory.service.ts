import prisma from '../lib/prisma';

/**
 * India statutory engine (P4): configurable PF / ESI / Professional Tax / TDS
 * per company, stored under the Configuration key `statutory_in` and merged
 * over sane defaults. The compute functions are pure and unit-tested.
 *
 * This is a payroll estimation engine for the pilot: PF/ESI follow the EPFO /
 * ESIC employee-share rules, PT follows state slab presets, and TDS uses the
 * FY 2025-26 new-regime slabs (or old regime) applied to annualised gross.
 * Employers remain responsible for verifying filings with their CA.
 */

export interface PtSlab {
  /** Monthly gross up to (and including) this amount; null = everything above. */
  upTo: number | null;
  amount: number;
}

export interface TaxSlab {
  /** Annual taxable income up to this amount; null = everything above. */
  upTo: number | null;
  rate: number; // 0.05 = 5%
}

export interface StatutoryConfig {
  pf: {
    enabled: boolean;
    /** Employee contribution rate on PF wages (default 12%). */
    employeeRate: number;
    /** Share of gross treated as basic wages when no structure says otherwise. */
    basicPercent: number;
    /** Monthly PF wage ceiling (EPFO: ₹15,000). */
    wageCeiling: number;
  };
  esi: {
    enabled: boolean;
    /** Employee contribution rate (ESIC: 0.75%). */
    employeeRate: number;
    /** Monthly gross ceiling for coverage (ESIC: ₹21,000). */
    wageCeiling: number;
  };
  pt: {
    enabled: boolean;
    /** State code the slabs were chosen for (informational). */
    state: string;
    slabs: PtSlab[];
  };
  tds: {
    enabled: boolean;
    regime: 'NEW' | 'OLD';
    /** Annual standard deduction applied to salary income. */
    standardDeduction: number;
    /** No tax when annual taxable income (after standard deduction) ≤ this. */
    rebateLimit: number;
    /** Health & education cess on computed tax. */
    cessRate: number;
    slabs: TaxSlab[];
  };
}

/** FY 2025-26 new-regime slabs. */
export const NEW_REGIME_SLABS: TaxSlab[] = [
  { upTo: 400000, rate: 0 },
  { upTo: 800000, rate: 0.05 },
  { upTo: 1200000, rate: 0.1 },
  { upTo: 1600000, rate: 0.15 },
  { upTo: 2000000, rate: 0.2 },
  { upTo: 2400000, rate: 0.25 },
  { upTo: null, rate: 0.3 },
];

/** Old-regime slabs (below-60, no deductions modelled beyond standard). */
export const OLD_REGIME_SLABS: TaxSlab[] = [
  { upTo: 250000, rate: 0 },
  { upTo: 500000, rate: 0.05 },
  { upTo: 1000000, rate: 0.2 },
  { upTo: null, rate: 0.3 },
];

/** Professional-tax presets for common states (monthly slabs). */
export const PT_STATE_PRESETS: Record<string, { label: string; slabs: PtSlab[] }> = {
  KA: { label: 'Karnataka', slabs: [{ upTo: 24999, amount: 0 }, { upTo: null, amount: 200 }] },
  MH: { label: 'Maharashtra', slabs: [{ upTo: 7500, amount: 0 }, { upTo: 10000, amount: 175 }, { upTo: null, amount: 200 }] },
  TG: { label: 'Telangana', slabs: [{ upTo: 15000, amount: 0 }, { upTo: 20000, amount: 150 }, { upTo: null, amount: 200 }] },
  AP: { label: 'Andhra Pradesh', slabs: [{ upTo: 15000, amount: 0 }, { upTo: 20000, amount: 150 }, { upTo: null, amount: 200 }] },
  TN: { label: 'Tamil Nadu', slabs: [{ upTo: 21000, amount: 0 }, { upTo: 30000, amount: 135 }, { upTo: 45000, amount: 315 }, { upTo: 60000, amount: 690 }, { upTo: 75000, amount: 1025 }, { upTo: null, amount: 1250 }] },
  WB: { label: 'West Bengal', slabs: [{ upTo: 10000, amount: 0 }, { upTo: 15000, amount: 110 }, { upTo: 25000, amount: 130 }, { upTo: 40000, amount: 150 }, { upTo: null, amount: 200 }] },
  GJ: { label: 'Gujarat', slabs: [{ upTo: 12000, amount: 0 }, { upTo: null, amount: 200 }] },
  MP: { label: 'Madhya Pradesh', slabs: [{ upTo: 18750, amount: 0 }, { upTo: 25000, amount: 125 }, { upTo: 33333, amount: 167 }, { upTo: null, amount: 208 }] },
  NONE: { label: 'No professional tax (e.g. Delhi, UP, Haryana, Rajasthan)', slabs: [{ upTo: null, amount: 0 }] },
  LEGACY: { label: 'Legacy GrandHR slabs', slabs: [{ upTo: 5000, amount: 0 }, { upTo: 10000, amount: 150 }, { upTo: 15000, amount: 175 }, { upTo: null, amount: 200 }] },
};

export const DEFAULT_STATUTORY_CONFIG: StatutoryConfig = {
  pf: { enabled: true, employeeRate: 0.12, basicPercent: 0.4, wageCeiling: 15000 },
  esi: { enabled: true, employeeRate: 0.0075, wageCeiling: 21000 },
  pt: { enabled: true, state: 'LEGACY', slabs: PT_STATE_PRESETS.LEGACY.slabs },
  tds: {
    enabled: true,
    regime: 'OLD',
    standardDeduction: 0,
    rebateLimit: 0,
    cessRate: 0,
    slabs: OLD_REGIME_SLABS,
  },
};

const STATUTORY_KEY = 'statutory_in';

const num = (v: any, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;

const slabList = (v: any, fallback: PtSlab[]): PtSlab[] => {
  if (!Array.isArray(v) || v.length === 0) return fallback;
  const out: PtSlab[] = [];
  for (const s of v) {
    const upTo = s?.upTo === null ? null : num(s?.upTo, NaN);
    const amount = num(s?.amount ?? s?.rate, NaN);
    if ((upTo === null || Number.isFinite(upTo)) && Number.isFinite(amount)) {
      out.push({ upTo, amount });
    }
  }
  return out.length ? out : fallback;
};

/** Merge a stored (possibly partial / hand-edited) config over the defaults. */
export function normalizeStatutoryConfig(raw: any): StatutoryConfig {
  const d = DEFAULT_STATUTORY_CONFIG;
  const tdsRegime = raw?.tds?.regime === 'NEW' ? 'NEW' : raw?.tds?.regime === 'OLD' ? 'OLD' : d.tds.regime;
  return {
    pf: {
      enabled: raw?.pf?.enabled !== undefined ? !!raw.pf.enabled : d.pf.enabled,
      employeeRate: Math.min(1, num(raw?.pf?.employeeRate, d.pf.employeeRate)),
      basicPercent: Math.min(1, num(raw?.pf?.basicPercent, d.pf.basicPercent)),
      wageCeiling: num(raw?.pf?.wageCeiling, d.pf.wageCeiling),
    },
    esi: {
      enabled: raw?.esi?.enabled !== undefined ? !!raw.esi.enabled : d.esi.enabled,
      employeeRate: Math.min(1, num(raw?.esi?.employeeRate, d.esi.employeeRate)),
      wageCeiling: num(raw?.esi?.wageCeiling, d.esi.wageCeiling),
    },
    pt: {
      enabled: raw?.pt?.enabled !== undefined ? !!raw.pt.enabled : d.pt.enabled,
      state: typeof raw?.pt?.state === 'string' ? raw.pt.state.slice(0, 20) : d.pt.state,
      slabs: slabList(raw?.pt?.slabs, d.pt.slabs),
    },
    tds: {
      enabled: raw?.tds?.enabled !== undefined ? !!raw.tds.enabled : d.tds.enabled,
      regime: tdsRegime,
      standardDeduction: num(raw?.tds?.standardDeduction, d.tds.standardDeduction),
      rebateLimit: num(raw?.tds?.rebateLimit, d.tds.rebateLimit),
      cessRate: Math.min(1, num(raw?.tds?.cessRate, d.tds.cessRate)),
      slabs: slabList(raw?.tds?.slabs, d.tds.slabs as unknown as PtSlab[]).map((s) => ({
        upTo: s.upTo,
        rate: Math.min(1, num((s as any).rate ?? (s as any).amount, 0)),
      })),
    },
  };
}

/** Load a company's statutory config (defaults when none is stored). */
export async function getStatutoryConfig(companyId?: string | null): Promise<StatutoryConfig> {
  if (!companyId) return DEFAULT_STATUTORY_CONFIG;
  try {
    const row = await prisma.configuration.findUnique({
      where: { companyId_key: { companyId, key: STATUTORY_KEY } },
    });
    if (!row || !row.isActive) return DEFAULT_STATUTORY_CONFIG;
    return normalizeStatutoryConfig(row.value);
  } catch {
    return DEFAULT_STATUTORY_CONFIG;
  }
}

/** Persist a company's statutory config (stored normalized). */
export async function saveStatutoryConfig(companyId: string, raw: any): Promise<StatutoryConfig> {
  const config = normalizeStatutoryConfig(raw);
  await prisma.configuration.upsert({
    where: { companyId_key: { companyId, key: STATUTORY_KEY } },
    create: {
      companyId,
      key: STATUTORY_KEY,
      category: 'PAYROLL',
      description: 'India statutory deduction settings (PF/ESI/PT/TDS)',
      value: config as any,
    },
    update: { value: config as any, isActive: true },
  });
  return config;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function computePf(monthlyGross: number, cfg: StatutoryConfig): number {
  if (!cfg.pf.enabled || monthlyGross <= 0) return 0;
  const pfWages = Math.min(monthlyGross * cfg.pf.basicPercent, cfg.pf.wageCeiling);
  return round2(pfWages * cfg.pf.employeeRate);
}

export function computeEsi(monthlyGross: number, cfg: StatutoryConfig): number {
  if (!cfg.esi.enabled || monthlyGross <= 0) return 0;
  if (monthlyGross > cfg.esi.wageCeiling) return 0;
  return round2(monthlyGross * cfg.esi.employeeRate);
}

export function computePt(monthlyGross: number, cfg: StatutoryConfig): number {
  if (!cfg.pt.enabled || monthlyGross <= 0) return 0;
  for (const slab of cfg.pt.slabs) {
    if (slab.upTo === null || monthlyGross <= slab.upTo) return round2(slab.amount);
  }
  return 0;
}

/** Progressive slab tax on an annual amount. */
export function slabTax(annualTaxable: number, slabs: TaxSlab[]): number {
  let tax = 0;
  let lower = 0;
  for (const slab of slabs) {
    const upper = slab.upTo === null ? Infinity : slab.upTo;
    if (annualTaxable > lower) {
      tax += (Math.min(annualTaxable, upper) - lower) * slab.rate;
    }
    if (annualTaxable <= upper) break;
    lower = upper;
  }
  return tax;
}

/** Monthly TDS from monthly gross (annualised, standard deduction, rebate, cess). */
export function computeTds(monthlyGross: number, cfg: StatutoryConfig): number {
  if (!cfg.tds.enabled || monthlyGross <= 0) return 0;
  const annualGross = monthlyGross * 12;
  const taxable = Math.max(0, annualGross - cfg.tds.standardDeduction);
  if (cfg.tds.rebateLimit > 0 && taxable <= cfg.tds.rebateLimit) return 0;
  const tax = slabTax(taxable, cfg.tds.slabs);
  const withCess = tax * (1 + cfg.tds.cessRate);
  return round2(withCess / 12);
}

export interface StatutoryBreakdown {
  pf: number;
  esi: number;
  pt: number;
  tds: number;
}

export function computeStatutory(monthlyGross: number, cfg: StatutoryConfig): StatutoryBreakdown {
  return {
    pf: computePf(monthlyGross, cfg),
    esi: computeEsi(monthlyGross, cfg),
    pt: computePt(monthlyGross, cfg),
    tds: computeTds(monthlyGross, cfg),
  };
}
