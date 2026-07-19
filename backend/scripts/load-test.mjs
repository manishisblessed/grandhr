#!/usr/bin/env node
/**
 * Dependency-free load test for GrandHR.
 *
 * Ramps a fixed number of concurrent "workers" that repeatedly hit a set of
 * endpoints for a given duration, then reports throughput, latency percentiles
 * and error rate. Uses only Node's built-in fetch (Node >= 18) so it runs in CI
 * without installing k6/autocannon.
 *
 * Usage:
 *   BASE_URL=https://api.example.com \
 *   LOGIN_EMAIL=admin@acme.com LOGIN_PASSWORD=secret \
 *   CONCURRENCY=50 DURATION=20 \
 *   npm run load:test
 *
 * If LOGIN_EMAIL/PASSWORD are omitted, only unauthenticated endpoints (health)
 * are exercised. Set ENDPOINTS to a comma-separated list to override defaults.
 */

const BASE_URL = (process.env.BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
const CONCURRENCY = parseInt(process.env.CONCURRENCY || '25', 10);
const DURATION_S = parseInt(process.env.DURATION || '15', 10);
const LOGIN_EMAIL = process.env.LOGIN_EMAIL;
const LOGIN_PASSWORD = process.env.LOGIN_PASSWORD;

// Authenticated read endpoints — the hot paths a real tenant hits constantly.
const DEFAULT_AUTHED = [
  '/api/employees',
  '/api/attendance',
  '/api/leaves/my-leaves',
  '/api/dashboard',
  '/api/payroll/my-payrolls',
];

const authedEndpoints = (process.env.ENDPOINTS
  ? process.env.ENDPOINTS.split(',')
  : DEFAULT_AUTHED
).map((s) => s.trim()).filter(Boolean);

const publicEndpoints = ['/healthz'];

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function login() {
  if (!LOGIN_EMAIL || !LOGIN_PASSWORD) return null;
  try {
    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: LOGIN_EMAIL, password: LOGIN_PASSWORD }),
    });
    const body = await res.json().catch(() => ({}));
    const token = body.accessToken || body.token;
    if (!token) {
      console.warn('⚠️  Login did not return a token; running public-only load test.');
      return null;
    }
    console.log('✓ Authenticated as', LOGIN_EMAIL);
    return token;
  } catch (err) {
    console.warn('⚠️  Login failed:', err.message, '— running public-only load test.');
    return null;
  }
}

async function run() {
  console.log(`\nLoad test → ${BASE_URL}`);
  console.log(`  concurrency=${CONCURRENCY}  duration=${DURATION_S}s\n`);

  const token = await login();
  const endpoints = token ? [...publicEndpoints, ...authedEndpoints] : publicEndpoints;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  const latencies = [];
  const statusCounts = {};
  let requests = 0;
  let errors = 0;

  const deadline = Date.now() + DURATION_S * 1000;
  let ep = 0;

  async function worker() {
    while (Date.now() < deadline) {
      const path = endpoints[ep++ % endpoints.length];
      const start = performance.now();
      try {
        const res = await fetch(`${BASE_URL}${path}`, { headers });
        // Drain the body so the connection can be reused.
        await res.text();
        const ms = performance.now() - start;
        latencies.push(ms);
        statusCounts[res.status] = (statusCounts[res.status] || 0) + 1;
        if (res.status >= 500) errors++;
      } catch {
        errors++;
        latencies.push(performance.now() - start);
      }
      requests++;
    }
  }

  const started = Date.now();
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const elapsed = (Date.now() - started) / 1000;

  latencies.sort((a, b) => a - b);
  const rps = requests / elapsed;

  console.log('── Results ──────────────────────────────');
  console.log(`  requests      : ${requests}`);
  console.log(`  throughput    : ${rps.toFixed(1)} req/s`);
  console.log(`  errors (5xx)  : ${errors} (${((errors / requests) * 100).toFixed(2)}%)`);
  console.log(`  latency p50   : ${percentile(latencies, 50).toFixed(1)} ms`);
  console.log(`  latency p95   : ${percentile(latencies, 95).toFixed(1)} ms`);
  console.log(`  latency p99   : ${percentile(latencies, 99).toFixed(1)} ms`);
  console.log(`  latency max   : ${(latencies[latencies.length - 1] || 0).toFixed(1)} ms`);
  console.log(`  status codes  : ${JSON.stringify(statusCounts)}`);
  console.log('─────────────────────────────────────────\n');

  // Non-zero exit if the service buckled — useful as a CI gate.
  const errorRate = requests ? errors / requests : 1;
  if (errorRate > 0.01) {
    console.error(`✗ Error rate ${(errorRate * 100).toFixed(2)}% exceeds 1% threshold.`);
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Load test crashed:', err);
  process.exit(1);
});
