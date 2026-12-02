import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Unit tests are pure (no DB/network); keep them fast and isolated.
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 10_000,
    // The integration suites share one Postgres and reset it between files;
    // running files in parallel would clash on seeds. Sequential is fast
    // enough (the suite is dominated by collect time).
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      // Deterministic key so encryption round-trip tests are stable.
      DATA_ENCRYPTION_KEY: 'test-data-encryption-key-0123456789',
      JWT_SECRET: 'test-jwt-secret-0123456789',
      // Integration tests need a real Postgres; override per machine with
      // TEST_DATABASE_URL (CI uses the default against its postgres service).
      DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgresql://test:test@localhost:5432/test',
      // Force the in-memory fallback: tests must never dial a real Redis
      // (a developer's .env may point at production).
      REDIS_URL: '',
      // Skip CAPTCHA in tests even when a developer's .env has a real secret.
      TURNSTILE_SECRET: '',
      // Keep pino request logs out of test output so failures stay readable.
      LOG_LEVEL: 'silent',
      // Deterministic Razorpay secrets for signature-verification tests —
      // also shadows any real keys in a developer's .env.
      RAZORPAY_KEY_ID: 'rzp_test_dummy',
      RAZORPAY_KEY_SECRET: 'test-razorpay-key-secret',
      RAZORPAY_WEBHOOK_SECRET: 'test-razorpay-webhook-secret',
    },
  },
});
