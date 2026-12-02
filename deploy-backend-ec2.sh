#!/bin/bash
# Run from repo root (e.g. ~/GrandHR). Updates repo and deploys the backend.
#
# Safe-by-default: pulls code, verifies required secrets exist in backend/.env,
# applies additive DB schema changes, builds, and restarts. Aborts before
# touching the running process if anything critical is missing.

set -e
cd "$(dirname "$0")"

ENV_FILE="backend/.env"

# ---- 0. Preconditions ------------------------------------------------------
if [ ! -f "$ENV_FILE" ]; then
  echo "❌ $ENV_FILE not found. Create it from backend/.env.template before deploying."
  exit 1
fi

# Reads a KEY's value from backend/.env (strips CR, quotes + surrounding whitespace).
env_val() {
  grep -E "^$1=" "$ENV_FILE" | head -n1 | cut -d= -f2- | tr -d '\r' | tr -d '"'"'"'' | xargs || true
}

MISSING=0
require() {
  local key="$1"; local val; val="$(env_val "$key")"
  if [ -z "$val" ] || [[ "$val" == CHANGE_ME* ]] || [[ "$val" == replace-me* ]]; then
    echo "❌ MISSING/placeholder required env: $key"
    MISSING=1
  fi
}
recommend() {
  local key="$1"; local val; val="$(env_val "$key")"
  if [ -z "$val" ]; then echo "⚠️  Recommended env not set: $key"; fi
}

echo "🔎 Checking environment ($ENV_FILE)..."
require DATABASE_URL
require DIRECT_URL
require JWT_SECRET
require DATA_ENCRYPTION_KEY   # rotating this makes existing KYC unreadable — keep stable
require REDIS_URL
recommend TURNSTILE_SECRET
recommend COOKIE_DOMAIN
recommend SENTRY_DSN
if [ "$(env_val NODE_ENV)" != "production" ]; then
  echo "⚠️  NODE_ENV is not 'production' (got '$(env_val NODE_ENV)')."
fi
if [ "$MISSING" -ne 0 ]; then
  echo "🛑 Aborting: fill the missing secrets in $ENV_FILE, then re-run."
  exit 1
fi
echo "✅ Required env present."

# ---- 1. Pull latest code ---------------------------------------------------
echo "📥 Pulling latest code..."
git pull origin main || true

# ---- 2. Install ------------------------------------------------------------
echo "📦 Installing backend deps..."
cd backend
npm ci --omit=optional

# ---- 3. Apply pending migrations -------------------------------------------
# ONE-TIME on an existing database (first deploy after migrations were added):
#   npx prisma migrate resolve --applied 0_init
# marks the baseline as already applied; migrate deploy then applies the rest.
echo "🗄️  Applying database migrations (prisma migrate deploy)..."
npx prisma migrate deploy

# The subscription gate fails CLOSED: a company without a subscription row is
# blocked from mutations. This backfill is idempotent (only touches companies
# with no subscription) and MUST run before the new build starts serving.
echo "🧾 Backfilling trial subscriptions for companies without one..."
npx tsx src/scripts/backfill-subscriptions.ts --apply

# ---- 4. Build (also runs prisma generate) ---------------------------------
echo "🏗️  Building backend..."
npm run build

# ---- 5. Restart ------------------------------------------------------------
echo "🔄 Restarting backend..."
# Kill the legacy process name so a stale duplicate server can never linger.
pm2 delete grandhr-api >/dev/null 2>&1 || true
pm2 restart grandhr-backend || {
  echo "⚠️  PM2 process not found. Starting..."
  pm2 start dist/index.js --name grandhr-backend
  pm2 save
}

echo "✅ Done. Status:"
pm2 status
echo "👉 Tail logs to confirm boot:  pm2 logs grandhr-backend --lines 40"
echo "   Expect '[redis] connected' and no DATA_ENCRYPTION_KEY warning."
