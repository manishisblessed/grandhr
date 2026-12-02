import { AuthRequest } from '../middleware/auth.middleware';
import prisma from '../lib/prisma';

/**
 * Multi-tenant scoping helpers. Every query over a company-owned model MUST be
 * constrained by these so a user of company A can never read/write company B's
 * data (BOLA / IDOR protection).
 *
 * SUPER_ADMIN (platform operator, no companyId) intentionally bypasses scoping.
 * Any other caller without a companyId "fails closed": the returned filter can
 * never match a real row.
 */

const SUPER_ADMIN = 'SUPER_ADMIN';
// Sentinel that no cuid will ever equal — used to fail closed.
const NEVER = '__no_company__';

function isUnscopedSuperAdmin(req: AuthRequest): boolean {
  return req.userRole === SUPER_ADMIN && !req.companyId;
}

/** Filter fragment for models with a direct `companyId` column. */
export function companyWhere(req: AuthRequest): Record<string, any> {
  if (isUnscopedSuperAdmin(req)) return {};
  return { companyId: req.companyId || NEVER };
}

/** Filter fragment for models related to an Employee (nested relation filter). */
export function employeeCompanyWhere(req: AuthRequest): Record<string, any> {
  if (isUnscopedSuperAdmin(req)) return {};
  return { employee: { companyId: req.companyId || NEVER } };
}

/**
 * Assert an already-loaded entity belongs to the caller's company. Returns true
 * when access is allowed. SUPER_ADMIN without a company always passes.
 */
export function ownsCompany(req: AuthRequest, entityCompanyId?: string | null): boolean {
  if (isUnscopedSuperAdmin(req)) return true;
  if (!req.companyId) return false;
  return entityCompanyId === req.companyId;
}

/**
 * Whether the caller may approve or reject a request they raised themselves
 * (their own leave or punch fix). HR and managers may not: they'd be signing
 * off their own paid time. A company admin may, because nobody in the company
 * sits above them to do it.
 */
export function canDecideOwnRequest(req: AuthRequest): boolean {
  return req.userRole === 'COMPANY_ADMIN' || req.userRole === SUPER_ADMIN;
}

/**
 * Whose requests (leave, punch fixes) the caller sees in approval queues and
 * may act on, on top of company scoping:
 *  - SUPER_ADMIN, COMPANY_ADMIN, HR: everyone in the company.
 *  - MANAGER: their team, i.e. their direct reports (employees whose
 *    `managerId` is the manager's own employee record). That's also who
 *    notifies them on a new request. Their own requests go to HR / a company
 *    admin like anyone else's.
 *  - anyone else: only themselves.
 */
export type ApprovalScope =
  | { kind: 'company' }
  | { kind: 'team'; managerEmployeeId: string }
  | { kind: 'self'; employeeId: string };

export async function approvalScope(req: AuthRequest): Promise<ApprovalScope> {
  const role = req.userRole;
  if (role === SUPER_ADMIN || role === 'COMPANY_ADMIN' || role === 'HR') return { kind: 'company' };
  const me = await prisma.employee.findFirst({
    where: { userId: req.userId || NEVER, companyId: req.companyId || NEVER },
    select: { id: true },
  });
  // No employee profile: a filter that matches nobody (fail closed).
  const id = me?.id ?? NEVER;
  return role === 'MANAGER' ? { kind: 'team', managerEmployeeId: id } : { kind: 'self', employeeId: id };
}

/** Employee filter fragment for a scope: merge it into a `where` on Employee. */
export function approvalScopeEmployeeWhere(scope: ApprovalScope): Record<string, any> {
  if (scope.kind === 'team') return { managerId: scope.managerEmployeeId };
  if (scope.kind === 'self') return { id: scope.employeeId };
  return {};
}

/** Whether an employee's requests fall inside the scope. */
export function inApprovalScope(
  scope: ApprovalScope,
  employee: { id: string; managerId?: string | null },
): boolean {
  if (scope.kind === 'company') return true;
  if (scope.kind === 'team') return employee.managerId === scope.managerEmployeeId;
  return employee.id === scope.employeeId;
}

/**
 * Load an employee only if it belongs to the caller's tenant; null otherwise.
 * Use this for every client-supplied employeeId before acting on it, so a
 * caller can never create payroll, reviews, documents, etc. for another
 * company's employee. Callers should answer 404 (not 403) on null, to avoid
 * confirming that a foreign id exists.
 */
export async function findEmployeeInScope(req: AuthRequest, employeeId: string) {
  if (isUnscopedSuperAdmin(req)) {
    return prisma.employee.findUnique({ where: { id: employeeId } });
  }
  return prisma.employee.findFirst({
    where: { id: employeeId, companyId: req.companyId || NEVER },
  });
}
