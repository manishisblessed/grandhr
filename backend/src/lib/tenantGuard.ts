import { AsyncLocalStorage } from 'async_hooks';

/**
 * Defense-in-depth tenant guard (P3).
 *
 * The auth middleware stores the request's tenant context here; a Prisma
 * client extension (lib/prisma.ts) asserts that LIST-type queries against
 * tenant-scoped models carry a tenant constraint. This does not replace the
 * controller-level scoping from utils/scope.ts — it catches the class of bug
 * P0 fixed (a forgotten `companyWhere`) before it ships again.
 *
 * Dev/test: throws, so the bug fails a test or blows up locally.
 * Prod: logs loudly (and Sentry picks it up via console.error capture) but
 * does not throw, so a false positive can't take down a tenant.
 */

export interface TenantContext {
  companyId?: string;
  role?: string;
  userId?: string;
}

export const tenantContext = new AsyncLocalStorage<TenantContext>();

// Operations that enumerate rows — where a missing tenant filter leaks data.
const LIST_OPS = new Set(['findMany', 'count', 'aggregate', 'groupBy', 'updateMany', 'deleteMany']);

// Models with a direct companyId column that hold tenant data.
const DIRECT_TENANT_MODELS = new Set([
  'Employee',
  'User',
  'Department',
  'Designation',
  'Location',
  'Shift',
  'Holiday',
  'LeavePolicy',
  'DocumentTemplate',
  'GeneratedDocument',
  'SupportTicket',
  'AutomationJob',
  'Candidate',
  'JobRequisition',
  'ActivityLog',
  'PaymentOrder',
]);

// Models scoped through their employee; a compliant query filters by
// employeeId or a nested employee.companyId.
const EMPLOYEE_TENANT_MODELS = new Set([
  'Leave',
  'LeaveBalance',
  'Attendance',
  'AttendanceRegularization',
  'AttendanceSummary',
  'Payroll',
  'SalaryStructure',
  'Document',
  'PerformanceReview',
]);

function hasTenantFilter(args: unknown, keys: string[]): boolean {
  // The serialized form catches filters at any nesting depth
  // (e.g. { employee: { companyId: ... } } or { user: { companyId: ... } }).
  const s = JSON.stringify(args ?? {});
  return keys.some((k) => s.includes(`"${k}"`));
}

/**
 * Returns an error message when the query looks unscoped, else null.
 * Exported separately so it can be unit tested without a Prisma client.
 */
export function checkTenantQuery(model: string, operation: string, args: unknown): string | null {
  const ctx = tenantContext.getStore();
  // No request context (scheduler, scripts, seeds) or platform operator: skip.
  if (!ctx || ctx.role === 'SUPER_ADMIN') return null;
  if (!LIST_OPS.has(operation)) return null;

  if (DIRECT_TENANT_MODELS.has(model)) {
    if (!hasTenantFilter(args, ['companyId'])) {
      return `[tenant-guard] ${model}.${operation} without a companyId filter (user=${ctx.userId}, company=${ctx.companyId})`;
    }
    return null;
  }

  if (EMPLOYEE_TENANT_MODELS.has(model)) {
    if (!hasTenantFilter(args, ['companyId', 'employeeId'])) {
      return `[tenant-guard] ${model}.${operation} without an employee/company filter (user=${ctx.userId}, company=${ctx.companyId})`;
    }
    return null;
  }

  return null;
}

export function assertTenantQuery(model: string, operation: string, args: unknown): void {
  const message = checkTenantQuery(model, operation, args);
  if (!message) return;

  // eslint-disable-next-line no-console
  console.error(message);
  if (process.env.NODE_ENV !== 'production') {
    throw new Error(message);
  }
}
