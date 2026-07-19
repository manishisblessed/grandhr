#!/usr/bin/env node
/**
 * Post-deploy smoke test for GrandHR. Dependency-free (built-in fetch, Node 18+).
 *
 * Verifies the service is up and, if credentials are provided, that an
 * authenticated session can read the core surfaces without 4xx/5xx. It is
 * READ-ONLY — it never creates or mutates data, so it is safe to run against
 * staging or production.
 *
 * Usage:
 *   BASE_URL=https://api.grandhr.in \
 *   LOGIN_EMAIL=admin@acme.com LOGIN_PASSWORD=secret \
 *   node backend/scripts/smoke-test.mjs
 *
 * Exits non-zero if any check fails (suitable as a CI/deploy gate).
 */

const BASE_URL = (process.env.BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
const LOGIN_EMAIL = process.env.LOGIN_EMAIL;
const LOGIN_PASSWORD = process.env.LOGIN_PASSWORD;

let pass = 0;
let fail = 0;

function ok(name) {
  pass++;
  console.log(`  \u2713 ${name}`);
}
function bad(name, detail) {
  fail++;
  console.log(`  \u2717 ${name}${detail ? ` — ${detail}` : ''}`);
}

async function check(name, fn) {
  try {
    await fn();
  } catch (err) {
    bad(name, err?.message || String(err));
  }
}

async function expectStatus(path, opts, allowed) {
  const res = await fetch(`${BASE_URL}${path}`, opts);
  await res.text().catch(() => {});
  if (!allowed.includes(res.status)) {
    throw new Error(`${path} returned ${res.status}, expected ${allowed.join('/')}`);
  }
  return res.status;
}

async function run() {
  console.log(`\nSmoke test \u2192 ${BASE_URL}\n`);

  // --- Liveness / readiness ---
  await check('GET /healthz is 200', async () => {
    const res = await fetch(`${BASE_URL}/healthz`);
    if (!res.ok) throw new Error(`status ${res.status}`);
    ok('GET /healthz is 200');
  });

  await check('GET /readyz reports DB up', async () => {
    const res = await fetch(`${BASE_URL}/readyz`);
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.status !== 'ready') {
      throw new Error(`status ${res.status} ${JSON.stringify(body)}`);
    }
    ok('GET /readyz reports DB up');
  });

  // --- Auth required on a protected route (no token -> 401) ---
  await check('Protected route rejects anonymous access', async () => {
    await expectStatus('/api/employees', {}, [401]);
    ok('Protected route rejects anonymous access (401)');
  });

  if (!LOGIN_EMAIL || !LOGIN_PASSWORD) {
    console.log('\n  (Set LOGIN_EMAIL / LOGIN_PASSWORD to run authenticated checks.)');
  } else {
    let token = null;
    let mfaRequired = false;

    await check('Login succeeds', async () => {
      const res = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: LOGIN_EMAIL, password: LOGIN_PASSWORD }),
      });
      const body = await res.json().catch(() => ({}));
      if (body.mfaRequired) {
        mfaRequired = true;
        ok('Login prompts for MFA (account is MFA-protected)');
        return;
      }
      token = body.accessToken || body.token;
      if (!res.ok || !token) throw new Error(`status ${res.status}`);
      ok('Login succeeds');
    });

    if (token && !mfaRequired) {
      const auth = { headers: { Authorization: `Bearer ${token}` } };
      const reads = [
        '/api/auth/profile',
        '/api/employees',
        '/api/dashboard/admin',
        '/api/leaves/my-leaves',
        '/api/attendance',
      ];
      for (const path of reads) {
        await check(`Authenticated GET ${path}`, async () => {
          // 200 expected; 403 acceptable if the role lacks that specific read.
          const status = await expectStatus(path, auth, [200, 403]);
          ok(`Authenticated GET ${path} (${status})`);
        });
      }
    }
  }

  console.log(`\n── ${pass} passed, ${fail} failed ──\n`);
  process.exit(fail > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error('Smoke test crashed:', err);
  process.exit(1);
});
