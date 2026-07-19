import { describe, it, expect } from 'vitest';
import { companyWhere, employeeCompanyWhere, ownsCompany } from '../src/utils/scope';
import type { AuthRequest } from '../src/middleware/auth.middleware';

/**
 * IDOR / multi-tenant isolation.
 *
 * These are the primitives every company-scoped query relies on. If any of
 * these regress, a user of company A could read/write company B's data, so we
 * pin the exact behaviour: scoped users are constrained to their company,
 * SUPER_ADMIN (no company) bypasses, and a broken/missing companyId FAILS CLOSED
 * (matches no rows) rather than open.
 */

function req(partial: Partial<AuthRequest>): AuthRequest {
  return partial as AuthRequest;
}

describe('companyWhere', () => {
  it('scopes a normal user to their own company', () => {
    expect(companyWhere(req({ userRole: 'HR', companyId: 'c1' }))).toEqual({ companyId: 'c1' });
  });

  it('lets an unscoped SUPER_ADMIN see everything (empty filter)', () => {
    expect(companyWhere(req({ userRole: 'SUPER_ADMIN' }))).toEqual({});
  });

  it('still scopes a SUPER_ADMIN that is bound to a company', () => {
    expect(companyWhere(req({ userRole: 'SUPER_ADMIN', companyId: 'c1' }))).toEqual({
      companyId: 'c1',
    });
  });

  it('fails closed when a non-super-admin has no companyId', () => {
    const where = companyWhere(req({ userRole: 'HR' }));
    expect(where.companyId).toBe('__no_company__');
    expect(where.companyId).not.toBeUndefined();
  });
});

describe('employeeCompanyWhere', () => {
  it('scopes nested employee relation to the caller company', () => {
    expect(employeeCompanyWhere(req({ userRole: 'MANAGER', companyId: 'c9' }))).toEqual({
      employee: { companyId: 'c9' },
    });
  });

  it('fails closed for a company-less non-super-admin', () => {
    expect(employeeCompanyWhere(req({ userRole: 'EMPLOYEE' }))).toEqual({
      employee: { companyId: '__no_company__' },
    });
  });

  it('is unconstrained for an unscoped SUPER_ADMIN', () => {
    expect(employeeCompanyWhere(req({ userRole: 'SUPER_ADMIN' }))).toEqual({});
  });
});

describe('ownsCompany', () => {
  it('allows access to an entity in the same company', () => {
    expect(ownsCompany(req({ userRole: 'HR', companyId: 'c1' }), 'c1')).toBe(true);
  });

  it('DENIES cross-company access (the core IDOR guard)', () => {
    expect(ownsCompany(req({ userRole: 'HR', companyId: 'c1' }), 'c2')).toBe(false);
  });

  it('denies when the caller has no company', () => {
    expect(ownsCompany(req({ userRole: 'HR' }), 'c1')).toBe(false);
  });

  it('denies when the entity has no company (null/undefined)', () => {
    expect(ownsCompany(req({ userRole: 'HR', companyId: 'c1' }), null)).toBe(false);
    expect(ownsCompany(req({ userRole: 'HR', companyId: 'c1' }), undefined)).toBe(false);
  });

  it('lets an unscoped SUPER_ADMIN reach any entity', () => {
    expect(ownsCompany(req({ userRole: 'SUPER_ADMIN' }), 'anything')).toBe(true);
  });
});
