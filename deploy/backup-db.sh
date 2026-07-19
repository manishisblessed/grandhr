#!/bin/bash
# GrandHR — PostgreSQL logical backup + retention.
#
# Neon already provides point-in-time restore (PITR); this is a belt-and-braces
# logical dump you control, uploaded off-box so an instance loss can't take the
# backups with it.
#
# Cron (daily at 02:15, keep 14 days), as the deploy user:
#   15 2 * * *  /opt/grandhr/deploy/backup-db.sh >> /var/log/grandhr-backup.log 2>&1
#
# Required env (put in /etc/grandhr/backup.env and `source` it, or set in cron):
#   DIRECT_URL   Postgres connection string (use the DIRECT/non-pooled URL)
#   BACKUP_DIR   Local staging dir (default /var/backups/grandhr)
#   S3_BUCKET    Optional: s3://your-bucket/grandhr-db  (needs awscli configured)
#   RETENTION_DAYS  Optional: default 14

set -euo pipefail

: "${DIRECT_URL:?DIRECT_URL is required (Postgres connection string)}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/grandhr}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="${BACKUP_DIR}/grandhr-${STAMP}.dump"

mkdir -p "$BACKUP_DIR"

echo "[backup] $(date -Is) starting dump -> ${FILE}"
# Custom format (-Fc) is compressed and restorable with pg_restore.
pg_dump --dbname="$DIRECT_URL" --format=custom --no-owner --no-privileges --file="$FILE"

echo "[backup] dump complete: $(du -h "$FILE" | cut -f1)"

if [ -n "${S3_BUCKET:-}" ]; then
    echo "[backup] uploading to ${S3_BUCKET}/"
    aws s3 cp "$FILE" "${S3_BUCKET}/" --only-show-errors
fi

echo "[backup] pruning local backups older than ${RETENTION_DAYS} days"
find "$BACKUP_DIR" -name 'grandhr-*.dump' -mtime +"$RETENTION_DAYS" -delete

echo "[backup] $(date -Is) done"

# ---- RESTORE DRILL (run in STAGING, never blindly against prod) --------------
#   createdb grandhr_restore_test
#   pg_restore --clean --if-exists --no-owner --dbname="postgresql://.../grandhr_restore_test" FILE.dump
#   # then run: npx prisma migrate status  to confirm schema parity
# A backup you have never restored is not a backup. Test this monthly.
