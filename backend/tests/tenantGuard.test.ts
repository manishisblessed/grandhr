import { describe, it, expect } from 'vitest';
import { checkTenantQuery, tenantContext } from '../src/lib/tenantGuard';

const asUser = <T>(fn: () => T): T =>
  tenantContext.run({ companyId: 'c1', role: 'HR', userId: 'u1' }, fn);

describe('tenant guard', () => {
  it('flags an unscoped findMany on a tenant model', () => {
    const msg = asUser(() => checkTenantQuery('Employee', 'findMany', { where: { isActive: true } }));
    expect(msg).toMatch(/Employee\.findMany/);
  });

  it('accepts a companyId filter at any depth', () => {
    expect(asUser(() => checkTenantQuery('Employee', 'findMany', { where: { companyId: 'c1' } }))).toBeNull();
    expect(
      asUser(() => checkTenantQuery('Payroll', 'findMany', { where: { employee: { companyId: 'c1' } } })),
    ).toBeNull();
  });

  it('accepts employeeId scoping for employee-child models', () => {
    expect(asUser(() => checkTenantQuery('Leave', 'findMany', { where: { employeeId: 'e1' } }))).toBeNull();
  });

  it('flags unscoped updateMany/deleteMany too', () => {
    expect(asUser(() => checkTenantQuery('Leave', 'updateMany', { where: { status: 'PENDING' }, data: {} }))).toMatch(
      /Leave\.updateMany/,
    );
  });

  it('ignores single-record operations (they are ownership-checked in controllers)', () => {
    expect(asUser(() => checkTenantQuery('Employee', 'findUnique', { where: { id: 'x' } }))).toBeNull();
  });

  it('skips when there is no request context (scheduler, scripts)', () => {
    expect(checkTenantQuery('Employee', 'findMany', { where: {} })).toBeNull();
  });

  it('skips the platform operator', () => {
    const msg = tenantContext.run({ role: 'SUPER_ADMIN', userId: 'root' }, () =>
      checkTenantQuery('Employee', 'findMany', { where: {} }),
    );
    expect(msg).toBeNull();
  });

  it('ignores non-tenant models', () => {
    expect(asUser(() => checkTenantQuery('Plan', 'findMany', { where: { isActive: true } }))).toBeNull();
  });
});
