import express from 'express';
import {
  register,
  login,
  refresh,
  logout,
  logoutAll,
  getProfile,
  updateProfile,
  forgotPassword,
  resetPassword,
  forgotUsername,
  verifyMfaLogin,
  setupMfa,
  enableMfa,
  disableMfa,
  changePassword,
  deleteAccount,
} from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth.middleware';
import { authLimiter, sensitiveLimiter } from '../middleware/rateLimiter.middleware';
import { verifyCaptcha } from '../middleware/captcha.middleware';

const router = express.Router();

// Permanently disabled (410): employees are invited by HR; companies register
// via /api/company/register. Kept mounted so old clients get a clear message.
router.post('/register', register);
router.post('/login', authLimiter, verifyCaptcha, login);
router.post('/mfa/verify-login', authLimiter, verifyMfaLogin);
router.post('/refresh', refresh);
router.post('/logout', logout);
router.post('/logout-all', authenticate, logoutAll);
router.get('/profile', authenticate, getProfile);
router.put('/profile', authenticate, updateProfile);
router.post('/mfa/setup', authenticate, sensitiveLimiter, setupMfa);
router.post('/mfa/enable', authenticate, sensitiveLimiter, enableMfa);
router.post('/mfa/disable', authenticate, sensitiveLimiter, disableMfa);
router.post('/forgot-password', sensitiveLimiter, verifyCaptcha, forgotPassword);
router.post('/reset-password', sensitiveLimiter, resetPassword);
router.post('/forgot-username', sensitiveLimiter, verifyCaptcha, forgotUsername);
// Paths match what the mobile app already calls (auth.service.ts).
router.put('/change-password', authenticate, sensitiveLimiter, changePassword);
router.post('/delete-account', authenticate, sensitiveLimiter, deleteAccount);

export default router;
