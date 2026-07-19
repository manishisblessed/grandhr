import prisma from '../lib/prisma';
import type { PushPayload } from './push.service';

/**
 * Expo push delivery for the native mobile app.
 *
 * The web app uses VAPID web-push (push.service.ts); the mobile app registers
 * an Expo push token instead. This sends to Expo's push API and prunes tokens
 * Expo reports as no longer registered (app uninstalled / permissions revoked).
 *
 * Requires no API key for the free tier; EXPO_ACCESS_TOKEN is used only if set
 * (recommended for production to raise rate limits / enable security).
 */

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

type ExpoMessage = {
  to: string;
  title: string;
  body?: string;
  data?: Record<string, unknown>;
  sound: 'default';
  channelId: 'default';
};

// Expo tokens look like ExponentPushToken[xxxx] or ExpoPushToken[xxxx].
function isExpoToken(token: string): boolean {
  return /^Expo(nent)?PushToken\[/.test(token);
}

export async function sendExpoPushToUser(
  userId: string,
  payload: PushPayload,
): Promise<{ sent: number; pruned: number }> {
  const rows = await prisma.devicePushToken.findMany({ where: { userId } });
  const tokens = rows.map((r) => r.token).filter(isExpoToken);
  if (tokens.length === 0) return { sent: 0, pruned: 0 };

  const messages: ExpoMessage[] = tokens.map((to) => ({
    to,
    title: payload.title,
    body: payload.body || payload.message || '',
    data: { ...(payload.data || {}), url: payload.url || payload.link },
    sound: 'default',
    channelId: 'default',
  }));

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (process.env.EXPO_ACCESS_TOKEN) {
    headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
  }

  let sent = 0;
  const expiredTokens: string[] = [];

  try {
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(messages),
    });
    const json: any = await res.json().catch(() => ({}));
    const tickets: any[] = Array.isArray(json?.data) ? json.data : [];

    tickets.forEach((ticket, i) => {
      if (ticket?.status === 'ok') {
        sent += 1;
      } else if (ticket?.details?.error === 'DeviceNotRegistered') {
        expiredTokens.push(tokens[i]);
      }
    });
  } catch (err: any) {
    console.warn('[expo-push] send failed:', err?.message || err);
    return { sent: 0, pruned: 0 };
  }

  if (expiredTokens.length > 0) {
    await prisma.devicePushToken
      .deleteMany({ where: { token: { in: expiredTokens } } })
      .catch(() => {});
  }

  if (sent > 0) {
    await prisma.devicePushToken
      .updateMany({ where: { userId }, data: { lastUsedAt: new Date() } })
      .catch(() => {});
  }

  return { sent, pruned: expiredTokens.length };
}

/** Upsert an Expo push token for a user (idempotent per device token). */
export async function registerDeviceToken(
  userId: string,
  token: string,
  platform?: string,
  device?: string,
): Promise<void> {
  if (!isExpoToken(token)) {
    throw new Error('Invalid Expo push token');
  }
  await prisma.devicePushToken.upsert({
    where: { token },
    create: { userId, token, platform, device },
    update: { userId, platform, device, lastUsedAt: new Date() },
  });
}
