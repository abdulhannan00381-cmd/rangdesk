#!/bin/sh
# Daily backup of the RangDesk database (Linux / macOS server). Run from cron.
# Restore: docker compose exec -T db psql -U rangdesk -d rangdesk < backups/rangdesk-YYYYmmdd-HHMM.sql
set -e
cd "$(dirname "$0")/.."
. ./.env
mkdir -p backups
STAMP=$(date +%Y%m%d-%H%M)
docker compose exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists > "backups/rangdesk-$STAMP.sql"
docker compose cp backend:/data/media "backups/media-$STAMP" 2>/dev/null || true
# Keep the newest 30 dumps
ls -1t backups/rangdesk-*.sql | tail -n +31 | xargs -r rm --
echo "Backup written: backups/rangdesk-$STAMP.sql"
