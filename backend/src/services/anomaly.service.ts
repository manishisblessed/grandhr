import { Request } from 'express';
import prisma from '../lib/prisma';
import { clientIp, recordSecurityEvent } from './audit.service';

/**
 * Login anomaly detection (B6 — "detect suspicious activities").
 *
 * On each successful login we compare the device (User-Agent) against the
 * user's recent successful logins. A never-before-seen device triggers:
 *   - a NEW_DEVICE_LOGIN audit event (for the security timeline), and
 *   - an in-app + push notification to the user so account takeover is visible
 *     even if the attacker has valid credentials.
 *
 * We deliberately key on User-Agent (stable per device) rather than IP (which
 * changes constantly on mobile networks) to keep false positives low, while
 * still surfacing the login IP in the alert. The very first login for an
 * account is never flagged.
 *
 * Must be called BEFORE recording the current LOGIN_SUCCESS so the current
 * session isn't counted as "already seen".
 */

const LOOKBACK_DAYS = 180;
const MAX_HISTORY = 100;

function shortDevice(ua?: string): string {
  if (!ua) return 'an unknown device';
  // Best-effort human label from the UA string.
  const m =
    /(iPhone|iPad|Android|Windows|Macintosh|Mac OS X|Linux|CrOS)/i.exec(ua)?.[1];
  return m ? `a new ${m} device` : 'a new device';
}

export async function checkLoginAnomaly(
  req: Request,
  user: { id: string; email?: string },
  companyId?: string | null,
): Promise<void> {
  try {
    const currentUa = (req.headers['user-agent'] as string) || '';
    const ip = clientIp(req);

    const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 3600 * 1000);
    const history = await prisma.auditLog.findMany({
      where: {
        userId: user.id,
        action: 'LOGIN_SUCCESS',
        createdAt: { gte: since },
      },
      select: { userAgent: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_HISTORY,
    });

    // Never flag the account's first-ever login.
    if (history.length === 0) return;

    const seen = new Set(history.map((h) => (h.userAgent || '').trim()).filter(Boolean));
    const isKnownDevice = currentUa && seen.has(currentUa.trim());
    if (isKnownDevice) return;

    // New device → record + alert.
    recordSecurityEvent(req, 'NEW_DEVICE_LOGIN', {
      userId: user.id,
      companyId: companyId ?? undefined,
      changes: { ip, userAgent: currentUa },
    });

    const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const { createNotificationHelper } = await import('../controllers/notification.controller');
    await createNotificationHelper(
      user.id,
      'New sign-in detected',
      `We noticed a sign-in from ${shortDevice(currentUa)}${ip ? ` (IP ${ip})` : ''} on ${when} IST. If this wasn't you, change your password immediately.`,
      'SECURITY',
      '/hr/security',
    );
  } catch (err: any) {
    // Anomaly detection is best-effort; never block login.
    console.warn('[anomaly] login check failed:', err?.message || err);
  }
}
