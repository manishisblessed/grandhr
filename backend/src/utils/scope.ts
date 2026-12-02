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
