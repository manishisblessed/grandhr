import { Request } from 'express';
import prisma from '../lib/prisma';

/**
 * Security / activity audit logging.
 *
 * Writes to the existing `audit_logs` table. All writes are best-effort and
 * fire-and-forget: an audit failure must never break the user-facing request.
 * These records are the backbone of "detect suspicious activity" (B6) — e.g.
 * repeated LOGIN_FAILURE / ACCOUNT_LOCKED / REFRESH_REUSE from one IP or user.
 */

export type SecurityAction =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILURE'
  | 'NEW_DEVICE_LOGIN'
  | 'ACCOUNT_LOCKED'
  | 'PASSWORD_RESET_REQUEST'
  | 'PASSWORD_RESET_SUCCESS'
  | 'PASSWORD_CHANGED'
  | 'PASSWORD_CHANGE_FAILED'
  | 'ACCOUNT_DELETE_FAILED'
  | 'ACCOUNT_DELETED'
  | 'REFRESH_REUSE_DETECTED'
  | 'DATA_EXPORT'
  | 'ACCOUNT_ERASURE'
  | 'LOGOUT'
  | 'LOGOUT_ALL';

export function clientIp(req: Request): string | undefined {
  const fwd = (req.headers['x-forwarded-for'] as string) || '';
  return fwd.split(',')[0]?.trim() || req.socket?.remoteAddress || undefined;
}

export function recordSecurityEvent(
  req: Request,
  action: SecurityAction,
  opts: {
    userId?: string | null;
    companyId?: string | null;
    entityId?: string | null;
    changes?: Record<string, any>;
  } = {},
): void {
  // Intentionally not awaited by callers.
  prisma.auditLog
    .create({
      data: {
        action,
        entityType: 'AUTH',
        entityId: opts.entityId ?? null,
        userId: opts.userId ?? null,
        companyId: opts.companyId ?? null,
        changes: opts.changes ?? undefined,
        ipAddress: clientIp(req),
        userAgent: (req.headers['user-agent'] as string) || undefined,
      },
    })
    .catch((err) => {
      console.warn('[audit] failed to record', action, err?.message);
    });
}
