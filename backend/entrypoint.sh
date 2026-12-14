#!/bin/sh
set -e
python manage.py migrate --noinput
python manage.py setup_shop
if [ "${SEED_DEMO:-0}" = "1" ]; then
  # Demo data only when explicitly asked for, and only into an empty database.
  python manage.py seed_demo --force --days "${SEED_DAYS:-365}" \
    || echo "WARNING: demo data did not finish loading. Reset with: docker compose down -v && docker compose up -d" >&2
fi
exec gunicorn rangdesk.wsgi:application --bind 0.0.0.0:8000 --workers "${GUNICORN_WORKERS:-3}" --timeout 120 --access-logfile -
