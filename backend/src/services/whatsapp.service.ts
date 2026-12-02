import { env } from '../config/env';
import prisma from '../lib/prisma';

/**
 * WhatsApp notifications via Meta's WhatsApp Cloud API (P4, India-market
 * channel). Entirely optional: enabled only when WHATSAPP_ACCESS_TOKEN and
 * WHATSAPP_PHONE_NUMBER_ID are set. Failures never block the in-app
 * notification, which stays the source of truth.
 *
 * Note: outside a 24-hour customer-service window the Cloud API only delivers
 * pre-approved template messages. Free-form text works when the employee has
 * messaged the business number (e.g. "START") within 24h — have employees
 * opt in by saving the company number and sending it a message, or register
 * a template and adapt sendWhatsAppText accordingly.
 */

const GRAPH_URL = 'https://graph.facebook.com/v21.0';

export const whatsappConfigured = (): boolean => env.WHATSAPP.enabled;

/** Normalise an Indian mobile number to Cloud-API digits (91XXXXXXXXXX). */
export function normalizeIndianPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits[1])) return `91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  // Any other plausible international number: pass through as-is.
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

export async function sendWhatsAppText(to: string, body: string): Promise<boolean> {
  if (!whatsappConfigured()) return false;
  const phone = normalizeIndianPhone(to);
  if (!phone) return false;
  try {
    const res = await fetch(`${GRAPH_URL}/${env.WHATSAPP.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone,
        type: 'text',
        text: { preview_url: false, body: body.slice(0, 4000) },
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.warn(`[whatsapp] send failed (${res.status}): ${detail.slice(0, 300)}`);
      return false;
    }
    return true;
  } catch (err: any) {
    console.warn('[whatsapp] send error:', err?.message || err);
    return false;
  }
}

/** Send a notification to a user's WhatsApp (their employee profile phone). */
export async function sendWhatsAppToUser(userId: string, title: string, message: string): Promise<boolean> {
  if (!whatsappConfigured()) return false;
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: { select: { phone: true } } },
    });
    const phone = user?.employee?.phone;
    if (!phone) return false;
    return sendWhatsAppText(phone, `*${title}*\n${message}`);
  } catch {
    return false;
  }
}
