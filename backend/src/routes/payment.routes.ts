import express from 'express';
import { createOrder, verifyPayment, razorpayWebhook } from '../controllers/payment.controller';
import { authenticate, authorize } from '../middleware/auth.middleware';
import { sensitiveLimiter } from '../middleware/rateLimiter.middleware';

const router = express.Router();

// Only a company admin can buy/renew the company's subscription.
router.post('/create-order', authenticate, authorize('COMPANY_ADMIN', 'SUPER_ADMIN'), sensitiveLimiter, createOrder);
router.post('/verify', authenticate, authorize('COMPANY_ADMIN', 'SUPER_ADMIN'), sensitiveLimiter, verifyPayment);

// Server-to-server from Razorpay — authenticated by HMAC signature, not session.
// (Raw body parser is mounted for this path in index.ts.)
router.post('/webhook', razorpayWebhook);

export default router;
