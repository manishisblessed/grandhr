# GrandHR — Go-Live Runbook

Single source of truth for deploying GrandHR (backend + web + mobile). Items
marked **[YOU]** need your cloud/DNS/store credentials; everything else is in
the repo. **Golden rule: run every step on staging first, then production.**

---

## 0. Pre-flight — what's already done in code

- Backend type-checks, web builds, mobile type-checks, **72 unit tests pass**
  (`cd backend && npm test`).
- Security: JWT hardening + rotation + session revocation, per-account lockout,
  HttpOnly cookies + CSRF, Redis rate limiting, MFA (TOTP), CAPTCHA, audit log,
  login anomaly alerts, tenant isolation (IDOR), subscription gate.
- Functional: onboarding → employees → attendance → payroll → leave/manager
  approvals → templates/e-sign/server PDF, dashboards on live data.
- Compliance: PII/KYC encryption at rest, GDPR export/erasure, bulk import.

What still needs a **running environment** (do on staging): DB schema push,
end-to-end smoke test, load test, backup restore drill.

---

## 1. Deploy flow (each release)

1. `git pull` on the box (or CI artifact).
2. `cd backend && npm ci`
3. Apply DB schema (see §3) against the target DB.
4. `npm run build` (runs `prisma generate && tsc`).
5. Restart: `pm2 reload grandhr-api` (or your service manager).
6. Smoke test: `curl https://api.grandhr.in/readyz` → `{"status":"ready"}`, then §6.

---

## 2. Secrets **[YOU]**

Put all secrets in the box's secret store / `/etc/grandhr/api.env` (chmod 600),
**never** in the repo. Template: `backend/.env.template`.

**Required (app hard-fails or degrades without these):**
| Var | Purpose | Generate |
|-----|---------|----------|
| `DATABASE_URL` / `DIRECT_URL` | Postgres (pooled / direct) | Neon console |
| `JWT_SECRET` | Auth signing; **rejected if placeholder in prod** | `openssl rand -base64 48` |
| `DATA_ENCRYPTION_KEY` | Encrypts KYC/PII at rest. **Set before any KYC entered; never rotate.** | `openssl rand -base64 48` |
| `REDIS_URL` | Rate limiting, refresh rotation, lockout | ElastiCache / redis-server |
| `CORS_ORIGIN` | Comma-separated web origins, no trailing slash | — |
| `COOKIE_DOMAIN` | e.g. `.grandhr.in` so cookies span app+api | — |
| `FRONTEND_URL` | Email/push CTA links | — |
| SMTP (`SMTP_HOST/PORT/USER/PASS`, `EMAIL_FROM`) | Outgoing email | provider |

**Recommended:** `TURNSTILE_SECRET` (CAPTCHA), `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`
(`npx web-push generate-vapid-keys`), `SENTRY_DSN`, `PASSWORD_BREACH_CHECK=true`,
tuning: `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL_DAYS`, `LOGIN_MAX_ATTEMPTS`,
`LOGIN_LOCKOUT_MINUTES`. **Optional:** `EXPO_ACCESS_TOKEN` (mobile push limits).

**Frontend build env** (Vite): `VITE_API_URL=https://api.grandhr.in/api`,
`VITE_TURNSTILE_SITE_KEY=<site key>` (must pair with backend `TURNSTILE_SECRET`).

---

## 3. Database schema for this release **[YOU]**

Schema is managed with **`prisma db push`** (no migrations folder). Run once per
database from the backend dir:

```bash
cd backend
npx prisma db push        # applies all model changes (idempotent)
npx prisma generate       # regenerate client (also runs in `npm run build`)
```

New objects added across recent stages (all additive / backward-compatible):
- `users`: `tokenVersion`, `mfaEnabled`, `mfaSecret`, `mfaRecoveryCodes`
- `generated_documents`: `requiresAck`, `acknowledgedAt`, `acknowledgedBy`,
  `signatureName`, `signatureIp`
- `device_push_tokens` (new table — Expo mobile push)

> `prisma db push` is safe to run on production here because every change is
> additive. Take a backup (§4) immediately before, as policy.

---

## 4. Backups **[YOU]**

- Neon PITR is on by default — confirm the retention window in the console.
- Logical dumps: `deploy/backup-db.sh` (cron daily → S3, 14-day retention).
- **Run a restore drill on staging before launch and monthly after.** A backup
  you have never restored is not a backup.

---

## 5. Infra **[YOU]**

- **Redis:** provision + set `REDIS_URL` (see §2).
- **TLS/Nginx/HSTS:** use `deploy/nginx-grandhr-tls.conf` for `api.grandhr.in`;
  issue certs with Certbot (HSTS is in the config). Node binds `127.0.0.1:5000`
  only. Put **Cloudflare / AWS WAF** in front for DDoS + edge rate limits.
- **Monitoring:** set `SENTRY_DSN`; point an uptime monitor at `/readyz` with
  Slack/email alerts.

---

## 6. Smoke test (run on staging after deploy)

Golden path — do each manually or via `node backend/scripts/smoke-test.mjs`:

- [ ] `GET /readyz` returns `ready`.
- [ ] Company onboarding (CAPTCHA renders if configured) → admin logs in.
- [ ] Add an employee → welcome email arrives → employee logs in.
- [ ] Enable MFA on an admin, log out, log back in with TOTP.
- [ ] Clock in / clock out; generate the monthly attendance summary.
- [ ] Generate payroll for the month; verify PF/ESI/PT/TDS + net.
- [ ] Apply leave as employee → approve as manager → balance updates.
- [ ] Generate a document from a template → download server PDF → e-sign.
- [ ] Bulk import a small CSV; confirm the per-row report.
- [ ] Employee: "Download my data" (GDPR export) returns a JSON file.
- [ ] Admin: suspend a company's subscription → confirm mutations return 402,
      reads still work; reactivate → mutations work again.
- [ ] Log in from a new browser → user receives a "new sign-in" notification.
- [ ] Load test: `BASE_URL=https://staging... CONCURRENCY=50 DURATION=30 npm run load:test`
      → p95 acceptable, error rate < 1%.

---

## 7. Mobile (Expo / EAS) **[YOU]**

> Mobile has **no `npm run build`** — that's expected. It builds via EAS.

1. Set `EXPO_PUBLIC_API_URL=https://api.grandhr.in/api` (+ optional flags in
   `mobile-app/.env`, see `app.config.js`).
2. Type-check: `cd mobile-app && npm run typecheck`.
3. Build: `npm run build:production` (all) / `:android` / `:ios`.
4. Submit: `npm run submit:android` / `submit:ios`.
5. Store metadata lives in `mobile-app/docs/` (privacy, data-safety, listing).
   Confirm push works on a physical device (Expo tokens need a real device).

---

## 8. Rollback

- Code: `git checkout <prev tag> && npm ci && npm run build && pm2 reload`.
- DB: all recent changes are additive/backward-compatible — no rollback needed.
  For destructive changes, restore the latest dump on staging first.
