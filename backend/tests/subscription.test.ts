import { describe, it, expect } from 'vitest';
import { evaluateLapsed, GRACE_PERIOD_MS } from '../src/middleware/subscription.middleware';

const future = () => new Date(Date.now() + 14 * 24 * 3600 * 1000);
const past = () => new Date(Date.now() - 14 * 24 * 3600 * 1000);
/** Expired, but still inside the 7-day grace window. */
const withinGrace = () => new Date(Date.now() - GRACE_PERIOD_MS / 2);

describe('subscription gate — evaluateLapsed', () => {
  it('fails CLOSED when there is no subscription record', () => {
    // Every company gets a trial at registration; legacy tenants are covered
    // by backfill-subscriptions.ts. A missing row means something is wrong.
    expect(evaluateLapsed(null)).toBe(true);
  });

  it('treats ACTIVE with no endDate as valid', () => {
    expect(evaluateLapsed({ status: 'ACTIVE', trialEndDate: null, endDate: null })).toBe(false);
  });

  it('treats ACTIVE within the paid period as valid', () => {
    expect(evaluateLapsed({ status: 'ACTIVE', trialEndDate: null, endDate: future() })).toBe(false);
  });

  it('gives ACTIVE a 7-day grace window after the paid period ends', () => {
    expect(evaluateLapsed({ status: 'ACTIVE', trialEndDate: null, endDate: withinGrace() })).toBe(false);
  });

  it('treats ACTIVE past the paid period + grace as lapsed', () => {
    expect(evaluateLapsed({ status: 'ACTIVE', trialEndDate: null, endDate: past() })).toBe(true);
  });

  it('treats a valid TRIAL as active', () => {
    expect(evaluateLapsed({ status: 'TRIAL', trialEndDate: future(), endDate: null })).toBe(false);
  });

  it('gives TRIAL the same grace window', () => {
    expect(evaluateLapsed({ status: 'TRIAL', trialEndDate: withinGrace(), endDate: null })).toBe(false);
  });

  it('treats an expired TRIAL (past grace) as lapsed', () => {
    expect(evaluateLapsed({ status: 'TRIAL', trialEndDate: past(), endDate: null })).toBe(true);
  });

  it('blocks SUSPENDED / CANCELLED / INACTIVE outright', () => {
    for (const status of ['SUSPENDED', 'CANCELLED', 'INACTIVE']) {
      expect(evaluateLapsed({ status, trialEndDate: null, endDate: null })).toBe(true);
    }
  });

  it('does not block an unknown status (cannot occur via the enum)', () => {
    expect(evaluateLapsed({ status: 'WEIRD', trialEndDate: null, endDate: null })).toBe(false);
  });
});
