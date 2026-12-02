import { describe, it, expect } from 'vitest';
import crypto from 'crypto';
import { RazorpayService } from '../src/services/razorpay.service';

// Secrets come from vitest.config.ts env (test-razorpay-*).
const KEY_SECRET = 'test-razorpay-key-secret';
const WEBHOOK_SECRET = 'test-razorpay-webhook-secret';

const sign = (secret: string, payload: string) =>
  crypto.createHmac('sha256', secret).update(payload).digest('hex');

describe('Razorpay signature verification', () => {
  it('accepts a correctly signed checkout callback', () => {
    const sig = sign(KEY_SECRET, 'order_123|pay_456');
    expect(RazorpayService.verifyPaymentSignature('order_123', 'pay_456', sig)).toBe(true);
  });

  it('rejects a checkout signature made with the wrong secret', () => {
    const sig = sign('attacker-secret', 'order_123|pay_456');
    expect(RazorpayService.verifyPaymentSignature('order_123', 'pay_456', sig)).toBe(false);
  });

  it('rejects a checkout signature for a different payment', () => {
    const sig = sign(KEY_SECRET, 'order_123|pay_456');
    expect(RazorpayService.verifyPaymentSignature('order_123', 'pay_OTHER', sig)).toBe(false);
  });

  it('rejects malformed signatures without throwing', () => {
    expect(RazorpayService.verifyPaymentSignature('order_123', 'pay_456', 'not-hex')).toBe(false);
    expect(RazorpayService.verifyPaymentSignature('order_123', 'pay_456', '')).toBe(false);
  });

  it('accepts a correctly signed webhook body', () => {
    const body = JSON.stringify({ event: 'payment.captured' });
    const sig = sign(WEBHOOK_SECRET, body);
    expect(RazorpayService.verifyWebhookSignature(Buffer.from(body), sig)).toBe(true);
  });

  it('rejects a webhook body that was tampered with after signing', () => {
    const body = JSON.stringify({ event: 'payment.captured' });
    const sig = sign(WEBHOOK_SECRET, body);
    const tampered = JSON.stringify({ event: 'payment.captured', extra: true });
    expect(RazorpayService.verifyWebhookSignature(Buffer.from(tampered), sig)).toBe(false);
  });
});
