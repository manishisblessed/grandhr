import { describe, it, expect } from 'vitest';
import { evaluateLapsed } from '../src/middleware/subscription.middleware';

const future = () => new Date(Date.now() + 7 * 24 * 3600 * 1000);
const past = () => new Date(Date.now() - 7 * 24 * 3600 * 1000);

describe('subscription gate — evaluateLapsed', () => {
  it('fails open when there is no subscription record', () => {
    expect(evaluateLapsed(null)).toBe(false);
  });

  it('treats ACTIVE with no endDate as valid', () => {
    expect(evaluateLapsed({ status: 'ACTIVE', trialEndDate: null, endDate: null })).toBe(false);
  });

  it('treats ACTIVE within the paid period as valid', () => {
    expect(evaluateLapsed({ status: 'ACTIVE', trialEndDate: null, endDate: future() })).toBe(false);
  });

  it('treats ACTIVE past the paid period as lapsed', () => {
    expect(evaluateLapsed({ status: 'ACTIVE', trialEndDate: null, endDate: past() })).toBe(true);
  });

  it('treats a valid TRIAL as active', () => {
    expect(evaluateLapsed({ status: 'TRIAL', trialEndDate: future(), endDate: null })).toBe(false);
  });

  it('treats an expired TRIAL as lapsed', () => {
    expect(evaluateLapsed({ status: 'TRIAL', trialEndDate: past(), endDate: null })).toBe(true);
  });

  it('blocks SUSPENDED / CANCELLED / INACTIVE outright', () => {
    for (const status of ['SUSPENDED', 'CANCELLED', 'INACTIVE']) {
      expect(evaluateLapsed({ status, trialEndDate: null, endDate: null })).toBe(true);
    }
  });

  it('does not block an unknown status (fails open)', () => {
    expect(evaluateLapsed({ status: 'WEIRD', trialEndDate: null, endDate: null })).toBe(false);
  });
});
