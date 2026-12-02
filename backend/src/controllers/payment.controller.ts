import { Response, Request } from 'express';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth.middleware';
import prisma from '../lib/prisma';
import { RazorpayService, razorpayConfigured } from '../services/razorpay.service';

const createOrderSchema = z.object({
  planId: z.string().min(1),
  billingPeriod: z.enum(['MONTHLY', 'YEARLY']).default('MONTHLY'),
  // Legacy clients send amount/currency/planName — all ignored; the server
  // computes the charge itself.
});

const verifySchema = z.object({
  orderId: z.string().min(1),
  paymentId: z.string().min(1),
  signature: z.string().min(1),
});

// POST /api/payments/create-order  (COMPANY_ADMIN only)
export const createOrder = async (req: AuthRequest, res: Response) => {
  try {
    if (!razorpayConfigured()) {
      return res.status(503).json({ message: 'Online payments are not configured yet. Please contact support.' });
    }
    const companyId = req.companyId;
    if (!companyId) return res.status(403).json({ message: 'No company context' });

    const { planId, billingPeriod } = createOrderSchema.parse(req.body);

    const result = await RazorpayService.createOrder({
      companyId,
      userId: req.userId!,
      planId,
      billingPeriod,
    });

    res.json(result);
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Invalid request', errors: error.errors });
    }
    console.error('[payments] create-order failed:', error?.message || error);
    res.status(400).json({ message: error?.message || 'Failed to create payment order' });
  }
};

// POST /api/payments/verify — browser checkout callback
export const verifyPayment = async (req: AuthRequest, res: Response) => {
  try {
    const { orderId, paymentId, signature } = verifySchema.parse(req.body);

    // The order must belong to the caller's company.
    const order = await prisma.paymentOrder.findUnique({ where: { razorpayOrderId: orderId } });
    if (!order || (req.userRole !== 'SUPER_ADMIN' && order.companyId !== req.companyId)) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (!RazorpayService.verifyPaymentSignature(orderId, paymentId, signature)) {
      await prisma.paymentOrder.update({
        where: { id: order.id },
        data: { status: 'FAILED' },
      });
      return res.status(400).json({ success: false, message: 'Payment verification failed' });
    }

    await RazorpayService.settleOrder(orderId, paymentId);

    res.json({ success: true, message: 'Payment verified. Your subscription is active.' });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ success: false, message: 'Invalid request' });
    }
    console.error('[payments] verify failed:', error?.message || error);
    res.status(500).json({ success: false, message: 'Payment verification failed' });
  }
};

// POST /api/payments/webhook — Razorpay server-to-server (raw body, no auth).
// Mounted with express.raw BEFORE the JSON body parser; req.body is a Buffer.
export const razorpayWebhook = async (req: Request, res: Response) => {
  try {
    const signature = req.headers['x-razorpay-signature'] as string | undefined;
    const raw = req.body as Buffer;
    if (!signature || !raw || !RazorpayService.verifyWebhookSignature(raw, signature)) {
      return res.status(400).json({ message: 'Invalid signature' });
    }

    const event = JSON.parse(raw.toString('utf8'));

    if (event?.event === 'payment.captured' || event?.event === 'order.paid') {
      const payment = event?.payload?.payment?.entity;
      const orderId: string | undefined = payment?.order_id;
      const paymentId: string | undefined = payment?.id;
      if (orderId && paymentId) {
        await RazorpayService.settleOrder(orderId, paymentId).catch((err) => {
          // Unknown order (e.g. created in the dashboard) — acknowledge anyway
          // so Razorpay stops retrying; settlement stays idempotent.
          console.warn('[payments] webhook settle skipped:', err?.message);
        });
      }
    } else if (event?.event === 'payment.failed') {
      const orderId: string | undefined = event?.payload?.payment?.entity?.order_id;
      if (orderId) {
        await prisma.paymentOrder.updateMany({
          where: { razorpayOrderId: orderId, status: 'CREATED' },
          data: { status: 'FAILED' },
        });
      }
    }

    res.json({ received: true });
  } catch (error: any) {
    console.error('[payments] webhook error:', error?.message || error);
    res.status(500).json({ message: 'Webhook processing failed' });
  }
};
