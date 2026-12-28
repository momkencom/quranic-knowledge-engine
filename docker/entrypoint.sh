#!/bin/sh
set -eu

APP_ROOT="${QKE_APP_ROOT:-/app}"

if [ "${MIGRATE_ON_BOOT:-true}" = "true" ]; then
  node "$APP_ROOT/scripts/run-migrations.mjs"
fi

if [ "${1:-}" = "web" ] && [ "${SEED_HAFS_SMART_ON_BOOT:-true}" = "true" ]; then
  node "$APP_ROOT/scripts/seed-hafs-smart.mjs"
fi

if [ "${1:-}" = "web" ] && [ "${SEED_QUL_ON_BOOT:-false}" = "true" ]; then
  if [ -f "$APP_ROOT/resources/qul-bundle.zip" ]; then
    case "${DATABASE_DRIVER:-sqlite}" in
      postgres|postgresql)
        echo "[qke-entrypoint] Seeding QUL with PostgreSQL adapter."
        node "$APP_ROOT/scripts/seed-qul.mjs"
        ;;
      *)
        echo "[qke-entrypoint] Merging QUL into SQLite database."
        node "$APP_ROOT/scripts/merge-qul-to-midad.mjs"
        ;;
    esac
  else
    echo "[qke-entrypoint] Skipping QUL seed: $APP_ROOT/resources/qul-bundle.zip is not present."
  fi
fi

if [ "${1:-}" = "web" ]; then
  shift
  if [ -f "$APP_ROOT/apps/web/.next/standalone/apps/web/server.js" ]; then
    exec node "$APP_ROOT/apps/web/.next/standalone/apps/web/server.js" "$@"
  fi
  if [ -f "$APP_ROOT/apps/web/.next/standalone/server.js" ]; then
    exec node "$APP_ROOT/apps/web/.next/standalone/server.js" "$@"
  fi
  echo "[qke-entrypoint] Next.js standalone server.js was not found." >&2
  exit 1
fi

exec "$@"
