import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { AuthRequest, REFRESH_COOKIE } from '../middleware/auth.middleware';
import { setAuthCookies, clearAuthCookies } from '../utils/cookies';
import {
  issueTokensForLogin,
  rotateRefreshToken,
  revokeRefreshToken,
  bumpTokenVersion,
  getLockoutState,
  recordFailedLogin,
  clearLoginAttempts,
} from '../services/token.service';
import { z } from 'zod';
import { sendRenderedEmail } from '../utils/email.util';
import {
  renderAccountDetailsEmail,
  renderPasswordChangedEmail,
  renderPasswordResetEmail,
} from '../utils/email-templates';
import prisma from '../lib/prisma';
import { validatePasswordStrength, isPasswordBreached } from '../utils/password';
import {
  issueResetToken,
  consumeResetToken,
  passwordFingerprint,
} from '../services/passwordReset.service';
import { recordSecurityEvent } from '../services/audit.service';
import {
  generateSecret,
  buildOtpauthUrl,
  buildQrDataUrl,
  verifyTotp,
  generateRecoveryCodes,
  consumeRecoveryCode,
  issueMfaChallenge,
  consumeMfaChallenge,
} from '../services/mfa.service';

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  employeeId: z.string().optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const register = async (req: Request, res: Response) => {
  try {
    const data = registerSchema.parse(req.body);
    const { email, password, firstName, lastName, employeeId } = data;

    const strength = validatePasswordStrength(password);
    if (!strength.ok) {
      return res.status(400).json({ message: strength.message });
    }
    if (await isPasswordBreached(password)) {
      return res.status(400).json({
        message: 'This password has appeared in a known data breach. Please choose a different one.',
      });
    }

    const existingUser = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists' });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const empId = employeeId || `EMP${Date.now()}`;

    const user = await prisma.user.create({
      data: {
        email: email.trim().toLowerCase(),
        password: hashedPassword,
        role: 'EMPLOYEE',
        employee: {
          create: {
            employeeId: empId,
            firstName,
            lastName,
          },
        },
      },
      include: { employee: true },
    });

    const { accessToken, refreshToken } = await issueTokensForLogin({
      id: user.id,
      role: user.role,
      tokenVersion: user.tokenVersion,
      companyId: user.employee?.companyId || undefined,
    });
    setAuthCookies(res, accessToken, refreshToken);

    res.status(201).json({
      message: 'User registered successfully',
      // token retained for mobile/API (Bearer) clients; web uses the cookie.
      token: accessToken,
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        employee: user.employee,
      },
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: 'Registration failed' });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const data = loginSchema.parse(req.body);
    const email = String(data.email).trim().toLowerCase();
    const { password } = data;

    // Per-account lockout (in addition to the per-IP auth rate limiter). This
    // blocks distributed credential-stuffing that rotates source IPs.
    const lockout = await getLockoutState(email);
    if (lockout.locked) {
      recordSecurityEvent(req, 'ACCOUNT_LOCKED', { changes: { email } });
      res.setHeader('Retry-After', String(lockout.retryAfterSeconds));
      return res.status(429).json({
        message: `Too many failed attempts. Try again in about ${Math.ceil(
          lockout.retryAfterSeconds / 60,
        )} minute(s).`,
      });
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        employee: {
          include: {
            department: true,
            designation: true,
          },
        },
      },
    });

    if (!user) {
      await recordFailedLogin(email);
      recordSecurityEvent(req, 'LOGIN_FAILURE', { changes: { email, reason: 'no_user' } });
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    if (user.isActive === false) {
      return res.status(403).json({ message: 'Your account has been deactivated. Please contact support@grandhr.in.' });
    }

    if (user.employee && user.employee.isActive === false) {
      return res.status(403).json({ message: 'Your employee account has been deactivated. Please contact your HR department.' });
    }

    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      await recordFailedLogin(email);
      recordSecurityEvent(req, 'LOGIN_FAILURE', {
        userId: user.id,
        changes: { email, reason: 'bad_password' },
      });
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    await clearLoginAttempts(email);

    // If MFA is enabled we do NOT issue session tokens yet. Instead we return a
    // short-lived challenge; the client must present a valid TOTP / recovery
    // code to POST /auth/mfa/verify-login to complete the sign-in.
    if (user.mfaEnabled) {
      const mfaToken = await issueMfaChallenge(user.id);
      return res.json({
        mfaRequired: true,
        mfaToken,
        message: 'Enter the 6-digit code from your authenticator app.',
      });
    }

    return finalizeLogin(req, res, user);
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: 'Login failed' });
  }
};

/**
 * Issues session tokens + cookies for an authenticated user and returns the
 * standard login response. Shared by password-only login and the MFA second
 * step so both paths behave identically.
 */
async function finalizeLogin(req: Request, res: Response, user: any) {
  const companyId = user.employee?.companyId || undefined;
  const { accessToken, refreshToken } = await issueTokensForLogin({
    id: user.id,
    role: user.role,
    tokenVersion: user.tokenVersion,
    companyId,
  });
  setAuthCookies(res, accessToken, refreshToken);

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLogin: new Date() },
  });

  // Detect + alert on new-device logins BEFORE recording this login, so the
  // current session isn't counted as an already-known device.
  const { checkLoginAnomaly } = await import('../services/anomaly.service');
  await checkLoginAnomaly(req, user, companyId);

  recordSecurityEvent(req, 'LOGIN_SUCCESS', { userId: user.id, companyId });

  return res.json({
    message: 'Login successful',
    // token retained for mobile/API (Bearer) clients; web uses the cookie.
    token: accessToken,
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      companyId,
      employee: user.employee,
    },
  });
}

const verifyMfaLoginSchema = z.object({
  mfaToken: z.string().min(1),
  code: z.string().min(1),
});

/**
 * Second step of an MFA login: exchange a valid challenge + TOTP/recovery code
 * for a real session. Accepts either a 6-digit TOTP or a one-time recovery code.
 */
export const verifyMfaLogin = async (req: Request, res: Response) => {
  try {
    const { mfaToken, code } = verifyMfaLoginSchema.parse(req.body);

    const userId = await consumeMfaChallenge(mfaToken);
    if (!userId) {
      return res.status(401).json({ message: 'Your verification session expired. Please sign in again.' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: { include: { department: true, designation: true } } },
    });
    if (!user || !user.mfaEnabled || !user.mfaSecret) {
      return res.status(401).json({ message: 'MFA is not configured for this account.' });
    }

    // Try TOTP first, then fall back to a one-time recovery code.
    let ok = verifyTotp(user.mfaSecret, code);
    if (!ok) {
      const stored = (user.mfaRecoveryCodes as string[] | null) || [];
      const remaining = consumeRecoveryCode(stored, code);
      if (remaining) {
        ok = true;
        await prisma.user.update({
          where: { id: user.id },
          data: { mfaRecoveryCodes: remaining },
        });
      }
    }

    if (!ok) {
      recordSecurityEvent(req, 'LOGIN_FAILURE', { userId: user.id, changes: { reason: 'bad_mfa_code' } });
      return res.status(401).json({ message: 'Invalid verification code.' });
    }

    return finalizeLogin(req, res, user);
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: 'Verification failed' });
  }
};

/**
 * Step 1 of enrolment: generate a secret + otpauth QR for the current user.
 * The secret is stored but MFA stays disabled until a code is verified.
 */
export const setupMfa = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return res.status(404).json({ message: 'User not found' });

    const secret = generateSecret();
    await prisma.user.update({ where: { id: userId }, data: { mfaSecret: secret, mfaEnabled: false } });

    const otpauthUrl = buildOtpauthUrl(user.email, secret);
    const qrDataUrl = await buildQrDataUrl(otpauthUrl);

    res.json({ secret, otpauthUrl, qrDataUrl });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to start MFA setup' });
  }
};

const enableMfaSchema = z.object({ code: z.string().min(1) });

/**
 * Step 2 of enrolment: verify a code against the stored secret, then enable MFA
 * and return one-time recovery codes (shown once).
 */
export const enableMfa = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { code } = enableMfaSchema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.mfaSecret) {
      return res.status(400).json({ message: 'Start MFA setup first.' });
    }
    if (!verifyTotp(user.mfaSecret, code)) {
      return res.status(400).json({ message: 'Invalid code. Please try again.' });
    }

    const { plain, hashed } = generateRecoveryCodes();
    await prisma.user.update({
      where: { id: userId },
      data: { mfaEnabled: true, mfaRecoveryCodes: hashed },
    });

    res.json({
      message: 'Two-factor authentication is now enabled.',
      recoveryCodes: plain,
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: error.message || 'Failed to enable MFA' });
  }
};

const disableMfaSchema = z.object({ code: z.string().optional(), password: z.string().optional() });

/** Disable MFA. Requires a valid current TOTP code or the account password. */
export const disableMfa = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { code, password } = disableMfaSchema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (!user.mfaEnabled) return res.json({ message: 'MFA is already disabled.' });

    const codeOk = code && user.mfaSecret ? verifyTotp(user.mfaSecret, code) : false;
    const pwOk = password ? await bcrypt.compare(password, user.password) : false;
    if (!codeOk && !pwOk) {
      return res.status(400).json({ message: 'Provide a valid authenticator code or your password to disable MFA.' });
    }

    await prisma.user.update({
      where: { id: userId },
      data: { mfaEnabled: false, mfaSecret: null, mfaRecoveryCodes: undefined },
    });

    res.json({ message: 'Two-factor authentication has been disabled.' });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: error.message || 'Failed to disable MFA' });
  }
};

/**
 * Exchange a valid refresh token for a fresh access + refresh pair. Reads the
 * refresh token from the HttpOnly cookie (web) or the request body (mobile).
 * Rotates the token and detects reuse.
 */
export const refresh = async (req: Request, res: Response) => {
  try {
    const presented: string | undefined =
      (req as any).cookies?.[REFRESH_COOKIE] || req.body?.refreshToken;

    if (!presented) {
      return res.status(401).json({ message: 'No refresh token provided' });
    }

    const { accessToken, refreshToken } = await rotateRefreshToken(presented);
    setAuthCookies(res, accessToken, refreshToken);

    res.json({ message: 'Token refreshed', token: accessToken, accessToken, refreshToken });
  } catch (error: any) {
    clearAuthCookies(res);
    if (error?.message === 'REFRESH_REUSE_DETECTED') {
      recordSecurityEvent(req, 'REFRESH_REUSE_DETECTED', {});
      return res.status(401).json({ message: 'Session compromised. Please sign in again.' });
    }
    return res.status(401).json({ message: 'Invalid or expired session. Please sign in again.' });
  }
};

/** Revoke the current refresh token and clear auth cookies. */
export const logout = async (req: AuthRequest, res: Response) => {
  try {
    const presented: string | undefined =
      (req as any).cookies?.[REFRESH_COOKIE] || req.body?.refreshToken;
    if (presented) await revokeRefreshToken(presented);
  } catch {
    /* best-effort */
  }
  clearAuthCookies(res);
  res.json({ message: 'Logged out successfully' });
};

/** Revoke every session for the current user (logout everywhere). */
export const logoutAll = async (req: AuthRequest, res: Response) => {
  try {
    if (req.userId) await bumpTokenVersion(req.userId);
  } catch {
    /* best-effort */
  }
  recordSecurityEvent(req, 'LOGOUT_ALL', { userId: req.userId });
  clearAuthCookies(res);
  res.json({ message: 'Signed out of all devices' });
};

export const getProfile = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        employee: {
          include: {
            department: true,
            designation: true,
            company: true,
          },
        },
      },
    });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        mfaEnabled: user.mfaEnabled,
        companyId: user.employee?.companyId,
        employee: user.employee,
      },
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Failed to fetch profile' });
  }
};

const updateProfileSchema = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
  dateOfBirth: z.string().optional(),
  emergencyContact: z.string().optional(),
  bloodGroup: z.string().optional(),
  avatar: z.string().optional(),
}).strict();

export const updateProfile = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const updateData = updateProfileSchema.parse(req.body);

    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        employee: {
          update: updateData,
        },
      },
      include: {
        employee: {
          include: {
            department: true,
            designation: true,
          },
        },
      },
    });

    res.json({
      message: 'Profile updated successfully',
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        companyId: user.employee?.companyId,
        employee: user.employee,
      },
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: 'Failed to update profile' });
  }
};

const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

export const forgotPassword = async (req: Request, res: Response) => {
  try {
    const { email } = forgotPasswordSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email },
      include: { employee: true },
    });

    // Always return success to prevent email enumeration
    if (!user) {
      return res.json({ message: 'If an account with that email exists, a reset link has been sent.' });
    }

    // Single-use, hashed, expiring token stored server-side (Redis/kv). The raw
    // token never touches our database and cannot be replayed once consumed.
    const resetToken = await issueResetToken(user.id, user.password);
    recordSecurityEvent(req, 'PASSWORD_RESET_REQUEST', { userId: user.id });

    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const resetLink = `${frontendUrl}/reset-password?token=${resetToken}`;
    const userName = user.employee?.firstName || user.email;

    await sendRenderedEmail(
      user.email,
      renderPasswordResetEmail({ userName, resetLink, expiryLabel: '1 hour' }),
    );

    res.json({ message: 'If an account with that email exists, a reset link has been sent.' });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Please provide a valid email address.' });
    }
    res.status(500).json({ message: 'Something went wrong. Please try again later.' });
  }
};

const resetPasswordSchema = z.object({
  token: z.string().min(1),
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

export const resetPassword = async (req: Request, res: Response) => {
  try {
    const { token, newPassword } = resetPasswordSchema.parse(req.body);

    // Enforce the unified password policy before burning the token.
    const strength = validatePasswordStrength(newPassword);
    if (!strength.ok) {
      return res.status(400).json({ message: strength.message });
    }

    // Single-use: the token is consumed (deleted) on first presentation.
    const record = await consumeResetToken(token);
    if (!record) {
      return res.status(400).json({ message: 'Invalid or expired reset link. Please request a new one.' });
    }

    const user = await prisma.user.findUnique({ where: { id: record.userId } });
    if (!user) {
      return res.status(404).json({ message: 'Account not found.' });
    }

    // Void the token if the password already changed since it was issued.
    if (passwordFingerprint(user.password) !== record.pwFingerprint) {
      return res.status(400).json({ message: 'Invalid or expired reset link. Please request a new one.' });
    }

    if (await isPasswordBreached(newPassword)) {
      return res.status(400).json({
        message: 'This password has appeared in a known data breach. Please choose a different one.',
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);

    await prisma.user.update({
      where: { id: record.userId },
      // Invalidate every outstanding access token — a reset logs the user out
      // everywhere, so a thief who triggered the reset can't ride old sessions.
      data: { password: hashedPassword, tokenVersion: { increment: 1 } },
    });

    recordSecurityEvent(req, 'PASSWORD_RESET_SUCCESS', { userId: user.id });

    const userName = user.email.split('@')[0];
    await sendRenderedEmail(
      user.email,
      renderPasswordChangedEmail({
        userName,
        supportEmail: 'support@grandhr.in',
        supportPhone: '+91-9090702705',
      }),
    );

    res.json({ message: 'Password has been reset successfully. You can now log in with your new password.' });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: error.errors[0]?.message || 'Validation error' });
    }
    res.status(500).json({ message: 'Something went wrong. Please try again later.' });
  }
};

const forgotUsernameSchema = z.object({
  email: z.string().email(),
});

export const forgotUsername = async (req: Request, res: Response) => {
  try {
    const { email } = forgotUsernameSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email },
      include: { employee: true },
    });

    if (!user) {
      return res.json({ message: 'If an account with that email exists, the login details have been sent.' });
    }

    const userName = user.employee
      ? `${user.employee.firstName} ${user.employee.lastName}`
      : 'User';

    await sendRenderedEmail(
      user.email,
      renderAccountDetailsEmail({
        userName,
        email: user.email,
        employeeId: user.employee?.employeeId,
        role: user.role,
      }),
    );

    res.json({ message: 'If an account with that email exists, the login details have been sent.' });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Please provide a valid email address.' });
    }
    res.status(500).json({ message: 'Something went wrong. Please try again later.' });
  }
};

