import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../utils/jwt.util';
import prisma from '../lib/prisma';
import { tenantContext } from '../lib/tenantGuard';
import { getRolePermissions, Permission } from '../config/permissions';

export interface AuthRequest extends Request {
  userId?: string;
  companyId?: string;
  userRole?: string;
  permissions?: Permission[];
}

export const ACCESS_COOKIE = 'gh_access';
export const REFRESH_COOKIE = 'gh_refresh';

/**
 * Extract the access token from either the HttpOnly cookie (web) or the
 * Authorization: Bearer header (mobile / API clients). Cookie wins if both are
 * present so that a stale header can't override a fresh web session.
 */
function extractToken(req: Request): string | undefined {
  const cookieToken = (req as any).cookies?.[ACCESS_COOKIE];
  if (cookieToken) return cookieToken;
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) return header.slice(7);
  return undefined;
}

export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const decoded = verifyAccessToken(token);

    // Enforce central revocation: the token's tokenVersion must still match the
    // user's current version, and the account must still be active.
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        tokenVersion: true,
        isActive: true,
        role: true,
        companyId: true,
        company: { select: { isActive: true } },
      },
    });
    if (!user || user.isActive === false) {
      return res.status(401).json({ message: 'Session is no longer valid' });
    }
    if ((decoded.tv ?? 0) !== user.tokenVersion) {
      return res.status(401).json({ message: 'Session expired, please sign in again' });
    }

    // The database is the source of truth for role and tenant. JWT claims are
    // never trusted for authorization decisions: a stale or forged claim must
    // not outrank the current DB state.
    req.userId = decoded.userId;
    req.companyId = user.companyId ?? undefined;
    req.userRole = user.role;

    // A suspended company locks out every one of its users immediately.
    if (user.company && user.company.isActive === false) {
      return res.status(403).json({
        message: 'Company account is suspended',
        code: 'COMPANY_SUSPENDED',
      });
    }

    // FAIL CLOSED: every non-platform user must belong to a tenant. Without
    // this, controllers that filter with `if (req.companyId)` would silently
    // return data across all tenants for a company-less account.
    if (req.userRole !== 'SUPER_ADMIN' && !req.companyId) {
      return res.status(403).json({
        message: 'Account is not linked to a company',
        code: 'NO_COMPANY',
      });
    }
    // Derive fine-grained permissions from the role matrix so requirePermission()
    // can enforce capability-based access downstream.
    req.permissions = getRolePermissions(req.userRole);

    // Run the rest of the request inside the tenant context so the Prisma
    // tenant-guard extension (lib/tenantGuard.ts) can assert that queries
    // issued on behalf of this user are tenant-scoped.
    tenantContext.run(
      { companyId: req.companyId, role: req.userRole, userId: req.userId },
      () => next(),
    );
  } catch (error) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
};

export const authorize = (...roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.userRole) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    if (!roles.includes(req.userRole)) {
      return res.status(403).json({ message: 'Insufficient permissions' });
    }

    next();
  };
};

/**
 * Capability-based authorization. The caller must hold ALL of the listed
 * permissions (derived from their role in the permission matrix). Use for
 * sensitive actions where "which capability" is clearer than "which role"
 * (e.g. requirePermission('PAYROLL_PROCESS')).
 */
export const requirePermission = (...required: Permission[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.userRole) {
      return res.status(401).json({ message: 'Authentication required' });
    }
    const held = req.permissions || getRolePermissions(req.userRole);
    const missing = required.filter((p) => !held.includes(p));
    if (missing.length > 0) {
      return res.status(403).json({
        message: 'Insufficient permissions',
        required,
      });
    }
    next();
  };
};
