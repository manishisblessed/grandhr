import crypto from 'crypto';
import Razorpay from 'razorpay';
import prisma from '../lib/prisma';
import { env } from '../config/env';
import { PricingService } from '../modules/pricing/services/pricing.service';
import { invalidateSubscriptionCache } from '../middleware/subscription.middleware';

/**
 * Razorpay billing (minimal, pilot-grade).
 *
 * Invariants:
 *  - The charge amount is ALWAYS computed server-side from the plan price and
 *    the company's active employee count. Client-supplied amounts are ignored.
 *  - Amounts are integer paise end-to-end (Razorpay's unit), so no float drift.
 *  - Activation is idempotent: verify + webhook can both fire for one payment.
 */

let client: Razorpay | null = null;

export function razorpayConfigured(): boolean {
  return !!(env.RAZORPAY.keyId && env.RAZORPAY.keySecret);
}

function getClient(): Razorpay {
  if (!razorpayConfigured()) {
    throw new Error('Payments are not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET missing)');
  }
  if (!client) {
    client = new Razorpay({
      key_id: env.RAZORPAY.keyId!,
      key_secret: env.RAZORPAY.keySecret!,
    });
  }
  return client;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CreateOrderInput {
  companyId: string;
  userId: string;
  planId: string;
  billingPeriod: 'MONTHLY' | 'YEARLY';
}

export interface CreateOrderResult {
  orderId: string;
  amount: number; // paise
  currency: string;
  key: string;
  planName: string;
  employeeCount: number;
  billingPeriod: 'MONTHLY' | 'YEARLY';
}

export class RazorpayService {
  /**
   * Create a checkout order. The amount is the plan's recurring charge for the
   * chosen period (monthly, or 12 months with the yearly discount) plus the
   * setup fee when this is the company's first paid invoice.
   */
  static async createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    const { companyId, userId, planId, billingPeriod } = input;

    const plan = await prisma.plan.findUnique({ where: { id: planId } });
    if (!plan || !plan.isActive) throw new Error('Plan not found');

    // Billable seats = active employees, floored at the plan's minimum seats
    // (minimum-billing model: a 3-person team on a min-5 plan pays for 5).
    const activeCount = await prisma.employee.count({ where: { companyId, isActive: true } });
    const employeeCount = Math.max(1, plan.minEmployees, activeCount);

    const existing = await prisma.subscription.findUnique({ where: { companyId } });
    const isFirstInvoice = !existing || !existing.isSetupFeePaid;

    // Server-side price: per-month recurring (with yearly discount applied by
    // PricingService) + one-time setup fee on the first invoice.
    const pricing = await PricingService.calculatePrice({
      planId,
      companyId,
      employeeCount,
      billingPeriod,
      isFirstInvoice,
    });

    const months = billingPeriod === 'YEARLY' ? 12 : 1;
    const recurringPerMonth = pricing.basePrice + pricing.addOnsTotal - pricing.discount;
    const amountPaise = Math.round((recurringPerMonth * months + pricing.setupFee) * 100);
    if (!Number.isInteger(amountPaise) || amountPaise < 100) {
      throw new Error('Computed amount is invalid'); // Razorpay minimum is ₹1
    }

    const rzpOrder = await getClient().orders.create({
      amount: amountPaise,
      currency: 'INR',
      // Razorpay caps receipt at 40 chars.
      receipt: `co_${companyId.slice(-12)}_${Date.now()}`,
      notes: { companyId, planId, billingPeriod },
    });

    await prisma.paymentOrder.create({
      data: {
        companyId,
        userId,
        planId,
        billingPeriod,
        employeeCount,
        amount: amountPaise,
        currency: 'INR',
        razorpayOrderId: rzpOrder.id,
      },
    });

    return {
      orderId: rzpOrder.id,
      amount: amountPaise,
      currency: 'INR',
      key: env.RAZORPAY.keyId!,
      planName: plan.name,
      employeeCount,
      billingPeriod,
    };
  }

  /** Checkout-callback signature: HMAC-SHA256(orderId|paymentId, key_secret). */
  static verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean {
    if (!env.RAZORPAY.keySecret) return false;
    const expected = crypto
      .createHmac('sha256', env.RAZORPAY.keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
    } catch {
      return false;
    }
  }

  /** Webhook signature: HMAC-SHA256(raw body, webhook secret). */
  static verifyWebhookSignature(rawBody: Buffer | string, signature: string): boolean {
    if (!env.RAZORPAY.webhookSecret) return false;
    const expected = crypto
      .createHmac('sha256', env.RAZORPAY.webhookSecret)
      .update(rawBody)
      .digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
    } catch {
      return false;
    }
  }

  /**
   * Mark an order paid and activate/extend the company's subscription.
   * Idempotent: a second call for the same order is a no-op, so the browser
   * verify call and the webhook can race safely.
   */
  static async settleOrder(razorpayOrderId: string, razorpayPaymentId: string): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const order = await tx.paymentOrder.findUnique({ where: { razorpayOrderId } });
      if (!order) throw new Error('Unknown payment order');
      if (order.status === 'PAID') return; // already settled (verify/webhook race)

      await tx.paymentOrder.update({
        where: { id: order.id },
        data: { status: 'PAID', razorpayPaymentId },
      });

      const months = order.billingPeriod === 'YEARLY' ? 12 : 1;
      const now = new Date();

      const current = await tx.subscription.findUnique({ where: { companyId: order.companyId } });
      // Extend from the current paid-through date when renewing early;
      // otherwise start the period now.
      const base =
        current?.endDate && current.endDate.getTime() > now.getTime() ? current.endDate : now;
      const endDate = new Date(base);
      endDate.setMonth(endDate.getMonth() + months);

      const amountRupees = order.amount / 100;

      const subscription = await tx.subscription.upsert({
        where: { companyId: order.companyId },
        create: {
          companyId: order.companyId,
          planId: order.planId,
          status: 'ACTIVE',
          billingPeriod: order.billingPeriod,
          employeeCount: order.employeeCount,
          basePrice: amountRupees,
          subtotal: amountRupees,
          total: amountRupees,
          startDate: now,
          endDate,
          nextBillingDate: endDate,
          isSetupFeePaid: true,
        },
        update: {
          planId: order.planId,
          status: 'ACTIVE',
          billingPeriod: order.billingPeriod,
          employeeCount: order.employeeCount,
          basePrice: amountRupees,
          subtotal: amountRupees,
          total: amountRupees,
          endDate,
          nextBillingDate: endDate,
          isSetupFeePaid: true,
          // A paid subscription is no longer in trial.
          trialEndDate: current?.trialEndDate ?? undefined,
        },
      });

      await tx.invoice.create({
        data: {
          subscriptionId: subscription.id,
          invoiceNumber: `INV-${now.getFullYear()}-${order.id.slice(-8).toUpperCase()}`,
          amount: amountRupees,
          status: 'PAID',
          dueDate: now,
          paidDate: now,
          paymentMethod: 'RAZORPAY',
          transactionId: razorpayPaymentId,
        },
      });
    });

    const order = await prisma.paymentOrder.findUnique({ where: { razorpayOrderId } });
    if (order) invalidateSubscriptionCache(order.companyId);
  }

  /** 14-day trial end used when a new company registers. */
  static trialEnd(days = 14): Date {
    return new Date(Date.now() + days * DAY_MS);
  }
}
