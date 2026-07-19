import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Unit tests are pure (no DB/network); keep them fast and isolated.
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 10_000,
    env: {
      NODE_ENV: 'test',
      // Deterministic key so encryption round-trip tests are stable.
      DATA_ENCRYPTION_KEY: 'test-data-encryption-key-0123456789',
      JWT_SECRET: 'test-jwt-secret-0123456789',
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    },
  },
});
