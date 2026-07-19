import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../utils/jwt.util';
import prisma from '../lib/prisma';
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
      select: { tokenVersion: true, isActive: true, role: true, companyId: true },
    });
    if (!user || user.isActive === false) {
      return res.status(401).json({ message: 'Session is no longer valid' });
    }
    if ((decoded.tv ?? 0) !== user.tokenVersion) {
      return res.status(401).json({ message: 'Session expired, please sign in again' });
    }

    req.userId = decoded.userId;
    req.companyId = decoded.companyId ?? user.companyId ?? undefined;
    req.userRole = decoded.role ?? user.role;
    // Derive fine-grained permissions from the role matrix so requirePermission()
    // can enforce capability-based access downstream.
    req.permissions = getRolePermissions(req.userRole);
    next();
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
