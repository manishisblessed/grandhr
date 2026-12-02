/**
 * Clamp a client-supplied page-size. Without a cap, ?limit=1000000 lets any
 * authenticated user pull an entire table in one request and stall the DB.
 */
export const clampLimit = (raw: unknown, def = 10, max = 100): number => {
  const n = parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n) || n <= 0) return def;
  return Math.min(n, max);
};
