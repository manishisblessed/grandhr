import Redis from 'ioredis';
import { env } from '../config/env';

/**
 * Redis is used for three security-critical concerns:
 *   1. Distributed rate limiting (across PM2 cluster / multiple EC2 instances)
 *   2. Opaque refresh-token storage + rotation / reuse detection
 *   3. Per-account failed-login lockout counters
 *
 * When REDIS_URL is not configured we fall back to an in-process Map so local
 * development and single-instance deployments still work. The fallback is NOT
 * safe across multiple instances — env.ts warns about this in production.
 */

let client: Redis | null = null;

if (env.REDIS_URL) {
  client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 3,
    lazyConnect: false,
    enableReadyCheck: true,
  });
  client.on('error', (err) => {
    // Do not crash the process on transient Redis errors; log once per burst.
    console.warn('[redis] connection error:', err.message);
  });
  client.on('connect', () => console.log('[redis] connected'));
}

export const redisClient = client;
export const isRedisEnabled = !!client;

// ---- Minimal KV abstraction with an in-memory fallback -----------------------
// Only the operations we actually need. Values are strings; callers serialise.

interface MemoryEntry {
  value: string;
  expiresAt: number | null;
}

const memory = new Map<string, MemoryEntry>();

function memoryGC() {
  const now = Date.now();
  for (const [k, v] of memory) {
    if (v.expiresAt !== null && v.expiresAt <= now) memory.delete(k);
  }
}

export const kv = {
  async get(key: string): Promise<string | null> {
    if (client) return client.get(key);
    memoryGC();
    const entry = memory.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      memory.delete(key);
      return null;
    }
    return entry.value;
  },

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (client) {
      if (ttlSeconds) await client.set(key, value, 'EX', ttlSeconds);
      else await client.set(key, value);
      return;
    }
    memory.set(key, {
      value,
      expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null,
    });
  },

  async del(key: string): Promise<void> {
    if (client) {
      await client.del(key);
      return;
    }
    memory.delete(key);
  },

  /** Atomic increment that also sets an expiry on first write. Returns new count. */
  async incrWithTtl(key: string, ttlSeconds: number): Promise<number> {
    if (client) {
      const count = await client.incr(key);
      if (count === 1) await client.expire(key, ttlSeconds);
      return count;
    }
    memoryGC();
    const existing = memory.get(key);
    const now = Date.now();
    if (!existing || (existing.expiresAt !== null && existing.expiresAt <= now)) {
      memory.set(key, { value: '1', expiresAt: now + ttlSeconds * 1000 });
      return 1;
    }
    const next = Number(existing.value) + 1;
    existing.value = String(next);
    return next;
  },

  /** Seconds remaining until key expiry, or 0 if none / expired. */
  async ttl(key: string): Promise<number> {
    if (client) {
      const t = await client.ttl(key);
      return t > 0 ? t : 0;
    }
    const entry = memory.get(key);
    if (!entry || entry.expiresAt === null) return 0;
    const remaining = Math.ceil((entry.expiresAt - Date.now()) / 1000);
    return remaining > 0 ? remaining : 0;
  },
};
