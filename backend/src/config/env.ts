import dotenv from 'dotenv';
import { z } from 'zod';

// Load .env files exactly once. Subsequent imports get a memoised object.
dotenv.config();

const stringList = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  // Bind address. Production default is loopback: nginx terminates TLS and
  // proxies to us, so the Node process must not be reachable from outside.
  HOST: z.string().optional(),

  // ---- Database ----
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine(
      (v) => /^postgres(ql)?:\/\//.test(v) || /^mongodb(\+srv)?:\/\//.test(v),
      'DATABASE_URL must be a Postgres or MongoDB connection string',
    ),
  DIRECT_URL: z.string().optional(),

  // ---- Auth ----
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters'),
  // Key for encrypting PII/KYC fields at rest (AES-256-GCM). Any string; it is
  // hashed to a 32-byte key. Keep it stable — rotating it makes existing
  // ciphertext undecryptable. Recommended: 32+ random chars.
  DATA_ENCRYPTION_KEY: z.string().min(16).optional(),
  JWT_EXPIRES_IN: z.string().default('7d'),
  // Short-lived access token (web + mobile). Refresh tokens are opaque and
  // stored server-side (Redis), so this stays small.
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  // Refresh token lifetime in days (used for the Redis TTL + cookie maxAge).
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  // Account lockout tuning (per-account, backed by Redis).
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().positive().default(15),

  // ---- HTTP ----
  CORS_ORIGIN: z.string().optional(),
  FRONTEND_URL: z.string().url().optional(),
  // Root domain used for auth cookies, e.g. ".grandhr.in" so the cookie is
  // shared between grandhr.in and api.grandhr.in. Leave unset in local dev.
  COOKIE_DOMAIN: z.string().optional(),

  // ---- Redis (rate limiting, refresh tokens, lockout) ----
  REDIS_URL: z.string().optional(),

  // ---- Email ----
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().optional(),
  SMTP_USER: z.string().optional(),
  EMAIL_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_PASSWORD: z.string().optional(),
  EMAIL_FROM: z.string().optional(),

  // ---- Cloudinary ----
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),

  // ---- Web Push ----
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),

  // ---- Razorpay ----
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),

  // ---- WhatsApp Cloud API (Meta) — optional notification channel ----
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),

  // ---- Observability ----
  SENTRY_DSN: z.string().url().optional(),
  SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.1),

  // Hosting helpers
  VERCEL: z.string().optional(),
  VERCEL_ENV: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  // Format Zod errors so the operator sees exactly which env vars are missing.
  const issues = parsed.error.issues
    .map((i) => `  · ${i.path.join('.')}: ${i.message}`)
    .join('\n');
  console.error('\n[env] Invalid environment configuration:\n' + issues + '\n');
  // In production we hard-fail — there is no graceful recovery from bad config.
  if (process.env.NODE_ENV === 'production') {
    process.exit(1);
  }
}

const data = parsed.success ? parsed.data : (envSchema.partial().parse(process.env) as Partial<z.infer<typeof envSchema>>);

// Production-only sanity checks. These prevent the app from launching with
// obviously-unsafe defaults (e.g. JWT_SECRET=='secret', dev hosts, etc.).
const productionWarnings: string[] = [];
if (data.NODE_ENV === 'production') {
  if (!data.JWT_SECRET || /^(secret|change[-_]?me|dev|password)$/i.test(data.JWT_SECRET)) {
    console.error('[env] JWT_SECRET appears to be a placeholder. Set a strong secret before launch.');
    process.exit(1);
  }
  if (!data.FRONTEND_URL) productionWarnings.push('FRONTEND_URL not set — emails and push CTAs will use defaults.');
  if (!data.CORS_ORIGIN) productionWarnings.push('CORS_ORIGIN not set — using a permissive default.');
  if (!data.SMTP_USER && !data.EMAIL_USER) productionWarnings.push('No SMTP credentials set — outgoing emails will fail.');
  if (!data.VAPID_PUBLIC_KEY || !data.VAPID_PRIVATE_KEY) {
    productionWarnings.push('VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY missing — Web Push notifications disabled.');
  }
  if (!data.SENTRY_DSN) productionWarnings.push('SENTRY_DSN not set — server errors will only be logged locally.');
  if (!data.DATA_ENCRYPTION_KEY) productionWarnings.push('DATA_ENCRYPTION_KEY not set — employee KYC/PII will be stored UNENCRYPTED. Set a stable secret to enable at-rest encryption.');
  if (!data.REDIS_URL) productionWarnings.push('REDIS_URL not set — rate limiting, refresh tokens and login lockout will use an in-memory fallback that does NOT work across multiple instances.');
  if (!data.COOKIE_DOMAIN) productionWarnings.push('COOKIE_DOMAIN not set — auth cookies will not be shared across app/api subdomains.');
  }
if (productionWarnings.length > 0) {
  console.warn('[env] Production warnings:\n' + productionWarnings.map((w) => '  · ' + w).join('\n'));
}

export const env = {
  NODE_ENV: data.NODE_ENV ?? 'development',
  isProduction: data.NODE_ENV === 'production',
  isDevelopment: data.NODE_ENV !== 'production' && data.NODE_ENV !== 'test',
  isTest: data.NODE_ENV === 'test',
  PORT: data.PORT ?? 5000,
  HOST: data.HOST || (data.NODE_ENV === 'production' ? '127.0.0.1' : '0.0.0.0'),
  DATABASE_URL: data.DATABASE_URL || '',
  DIRECT_URL: data.DIRECT_URL,
  JWT_SECRET: data.JWT_SECRET || 'unsafe-dev-secret',
  DATA_ENCRYPTION_KEY: data.DATA_ENCRYPTION_KEY,
  JWT_EXPIRES_IN: data.JWT_EXPIRES_IN || '7d',
  ACCESS_TOKEN_TTL: data.ACCESS_TOKEN_TTL || '15m',
  REFRESH_TOKEN_TTL_DAYS: data.REFRESH_TOKEN_TTL_DAYS ?? 30,
  LOGIN_MAX_ATTEMPTS: data.LOGIN_MAX_ATTEMPTS ?? 5,
  LOGIN_LOCKOUT_MINUTES: data.LOGIN_LOCKOUT_MINUTES ?? 15,
  CORS_ORIGIN: data.CORS_ORIGIN,
  CORS_ORIGINS: data.CORS_ORIGIN
    ? data.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
    : [],
  FRONTEND_URL: data.FRONTEND_URL,
  COOKIE_DOMAIN: data.COOKIE_DOMAIN,
  REDIS_URL: data.REDIS_URL,
  SMTP: {
    host: data.SMTP_HOST,
    port: data.SMTP_PORT,
    user: data.SMTP_USER || data.EMAIL_USER,
    pass: data.SMTP_PASS || data.EMAIL_PASSWORD,
    from: data.EMAIL_FROM,
  },
  CLOUDINARY: {
    name: data.CLOUDINARY_CLOUD_NAME,
    key: data.CLOUDINARY_API_KEY,
    secret: data.CLOUDINARY_API_SECRET,
  },
  PUSH: {
    publicKey: data.VAPID_PUBLIC_KEY,
    privateKey: data.VAPID_PRIVATE_KEY,
    subject: data.VAPID_SUBJECT || 'mailto:noreply@grandhr.in',
    enabled: !!(data.VAPID_PUBLIC_KEY && data.VAPID_PRIVATE_KEY),
  },
  RAZORPAY: {
    keyId: data.RAZORPAY_KEY_ID,
    keySecret: data.RAZORPAY_KEY_SECRET,
    webhookSecret: data.RAZORPAY_WEBHOOK_SECRET,
  },
  SENTRY: {
    dsn: data.SENTRY_DSN,
    tracesSampleRate: data.SENTRY_TRACES_SAMPLE_RATE ?? 0.1,
    enabled: !!data.SENTRY_DSN,
  },
  WHATSAPP: {
    accessToken: data.WHATSAPP_ACCESS_TOKEN,
    phoneNumberId: data.WHATSAPP_PHONE_NUMBER_ID,
    enabled: !!(data.WHATSAPP_ACCESS_TOKEN && data.WHATSAPP_PHONE_NUMBER_ID),
  },
  IS_VERCEL: data.VERCEL === '1' || !!data.VERCEL_ENV,
};

export type AppEnv = typeof env;
