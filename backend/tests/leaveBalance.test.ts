import { describe, it, expect } from 'vitest';
import { computeLeaveBalance } from '../src/modules/leave/services/leave-balance.service';

describe('computeLeaveBalance', () => {
  it('accrues by months elapsed times the accrual rate', () => {
    const r = computeLeaveBalance({ accrualRate: 1.5, monthsElapsed: 6, used: 0 });
    expect(r.accrued).toBe(9);
    expect(r.balance).toBe(9);
  });

  it('subtracts used leave from the balance', () => {
    const r = computeLeaveBalance({ accrualRate: 2, monthsElapsed: 6, used: 5 });
    expect(r.accrued).toBe(12);
    expect(r.used).toBe(5);
    expect(r.balance).toBe(7);
  });

  it('treats a missing accrual rate as zero accrual', () => {
    const r = computeLeaveBalance({ accrualRate: null, monthsElapsed: 6, used: 2 });
    expect(r.accrued).toBe(0);
    expect(r.balance).toBe(-2);
  });

  it('adds carry-forward when the policy allows it', () => {
    const r = computeLeaveBalance({
      accrualRate: 1,
      monthsElapsed: 12,
      used: 0,
      carryForwardEnabled: true,
      previousBalance: 4,
    });
    expect(r.carryForward).toBe(4);
    expect(r.balance).toBe(16);
  });

  it('caps carry-forward at the policy maximum', () => {
    const r = computeLeaveBalance({
      accrualRate: 1,
      monthsElapsed: 12,
      used: 0,
      carryForwardEnabled: true,
      maxCarryForward: 5,
      previousBalance: 20,
    });
    expect(r.carryForward).toBe(5);
    expect(r.balance).toBe(17);
  });

  it('ignores carry-forward when the policy disables it', () => {
    const r = computeLeaveBalance({
      accrualRate: 1,
      monthsElapsed: 12,
      used: 0,
      carryForwardEnabled: false,
      previousBalance: 20,
    });
    expect(r.carryForward).toBe(0);
    expect(r.balance).toBe(12);
  });

  it('never carries a negative prior-year balance forward as debt', () => {
    const r = computeLeaveBalance({
      accrualRate: 1,
      monthsElapsed: 3,
      used: 0,
      carryForwardEnabled: true,
      previousBalance: -4,
    });
    expect(r.carryForward).toBe(0);
    expect(r.balance).toBe(3);
  });
});
