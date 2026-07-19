import { describe, it, expect, vi } from 'vitest';
import { getRolePermissions, ROLE_PERMISSIONS } from '../src/config/permissions';
import { requirePermission } from '../src/middleware/auth.middleware';
import type { AuthRequest } from '../src/middleware/auth.middleware';
import type { Response } from 'express';

describe('permission matrix', () => {
  it('grants SUPER_ADMIN every permission', () => {
    expect(getRolePermissions('SUPER_ADMIN')).toEqual(ROLE_PERMISSIONS.SUPER_ADMIN);
    expect(getRolePermissions('SUPER_ADMIN')).toContain('COMPANY_DELETE');
  });

  it('does NOT let HR delete employees (only admins can)', () => {
    expect(getRolePermissions('HR')).not.toContain('EMPLOYEE_DELETE');
    expect(getRolePermissions('COMPANY_ADMIN')).toContain('EMPLOYEE_DELETE');
  });

  it('does NOT let HR process/lock payroll', () => {
    expect(getRolePermissions('HR')).not.toContain('PAYROLL_PROCESS');
    expect(getRolePermissions('HR')).not.toContain('PAYROLL_LOCK');
    expect(getRolePermissions('HR')).toContain('PAYROLL_CREATE');
  });

  it('lets MANAGER approve leave but not create employees', () => {
    expect(getRolePermissions('MANAGER')).toContain('LEAVE_APPROVE');
    expect(getRolePermissions('MANAGER')).not.toContain('EMPLOYEE_CREATE');
  });

  it('limits EMPLOYEE to self-service reads/creates only', () => {
    const perms = getRolePermissions('EMPLOYEE');
    expect(perms).toContain('LEAVE_CREATE');
    expect(perms).not.toContain('LEAVE_APPROVE');
    expect(perms).not.toContain('PAYROLL_VIEW');
  });

  it('returns [] for unknown/undefined roles', () => {
    expect(getRolePermissions(undefined)).toEqual([]);
    expect(getRolePermissions('NONSENSE')).toEqual([]);
  });
});

function mockRes() {
  const res = {} as Response & { statusCode?: number; body?: any };
  res.status = vi.fn().mockImplementation((code: number) => {
    (res as any).statusCode = code;
    return res;
  }) as any;
  res.json = vi.fn().mockImplementation((body: any) => {
    (res as any).body = body;
    return res;
  }) as any;
  return res;
}

describe('requirePermission middleware', () => {
  it('calls next() when the role holds the permission', () => {
    const mw = requirePermission('PAYROLL_CREATE');
    const req = { userRole: 'HR', permissions: getRolePermissions('HR') } as AuthRequest;
    const res = mockRes();
    const next = vi.fn();
    mw(req, res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('403s when the role lacks the permission', () => {
    const mw = requirePermission('PAYROLL_PROCESS');
    const req = { userRole: 'HR', permissions: getRolePermissions('HR') } as AuthRequest;
    const res = mockRes();
    const next = vi.fn();
    mw(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('requires ALL listed permissions', () => {
    const mw = requirePermission('LEAVE_APPROVE', 'PAYROLL_PROCESS');
    const req = { userRole: 'MANAGER', permissions: getRolePermissions('MANAGER') } as AuthRequest;
    const res = mockRes();
    const next = vi.fn();
    mw(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('401s when unauthenticated (no role)', () => {
    const mw = requirePermission('EMPLOYEE_VIEW');
    const req = {} as AuthRequest;
    const res = mockRes();
    const next = vi.fn();
    mw(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('derives permissions from role when req.permissions is absent', () => {
    const mw = requirePermission('EMPLOYEE_DELETE');
    const req = { userRole: 'COMPANY_ADMIN' } as AuthRequest;
    const res = mockRes();
    const next = vi.fn();
    mw(req, res, next);
    expect(next).toHaveBeenCalledOnce();
  });
});
