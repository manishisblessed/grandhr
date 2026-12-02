import api from './api';
import { User } from '../types';

interface LoginResponse {
  user: User;
  token: string;
  refreshToken?: string;
  /** Present (with mfaToken) when the account has TOTP enabled. */
  mfaRequired?: boolean;
  mfaToken?: string;
}

export const AuthService = {
  login: (email: string, password: string) =>
    api.post<LoginResponse>('/auth/login', { email, password }),

  /** Second step of an MFA login: exchange the challenge + TOTP code for a session. */
  verifyMfaLogin: (mfaToken: string, code: string) =>
    api.post<LoginResponse>('/auth/mfa/verify-login', { mfaToken, code }),

  register: (data: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    employeeId?: string;
    role: string;
  }) => api.post<LoginResponse>('/auth/register', data),

  getProfile: () => api.get<{ user: User & { mfaEnabled?: boolean } }>('/auth/profile'),

  logout: () => api.post('/auth/logout').catch(() => {}),

  forgotPassword: (email: string) =>
    api.post('/auth/forgot-password', { email }),

  resetPassword: (token: string, password: string) =>
    api.post('/auth/reset-password', { token, newPassword: password }),

  changePassword: (currentPassword: string, newPassword: string) =>
    api.put('/auth/change-password', { currentPassword, newPassword }),

  /**
   * Initiates account deletion. Requires password re-authentication to
   * guard against lost-device / session-hijack deletions.
   *
   * Google Play Developer Policy (Dec 2023): apps with user accounts must
   * offer an in-app way to request account + data deletion.
   */
  deleteAccount: (currentPassword: string) =>
    api.post('/auth/delete-account', { currentPassword }),
};
