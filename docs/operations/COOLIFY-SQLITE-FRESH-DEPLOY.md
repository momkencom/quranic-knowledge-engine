# Fresh SQLite deployment on Coolify

This compose file is for a separate, fresh Midad deployment. It must not reuse the PostgreSQL application's volumes or public domains before acceptance.

## Database and storage

- All application services explicitly set `DATABASE_DRIVER=sqlite`.
- All three services use `SQLITE_PATH=/app/data/qke.sqlite`.
- The same named volume is mounted at `/app/data` in Web, API, and MCP so all processes share one SQLite database file.
- Redis has its own independent persistent volume.
- Compose project and volume names are intentionally unique: `qke-midad-sqlite`, `qke_midad_sqlite_appdata`, and `qke_midad_sqlite_redisdata`.
- No PostgreSQL service is created and no existing PostgreSQL volume is mounted.
- Web owns schema initialization and bundled QUL seeding. For SQLite, the entrypoint uses `merge-qul-to-midad.mjs`; PostgreSQL retains `seed-qul.mjs`. API and MCP do not run migrations on boot.
- The Web health-check start period is extended to 300 seconds to allow first-run QUL import to complete before Coolify marks the container unhealthy.

## Required Coolify environment

Set these as application runtime variables before deploying:

- `QKE_MCP_TOKEN_PEPPER`: a new high-entropy secret for this deployment.
- `APP_URL`: the temporary staging URL until final domain cutover.
- `QKE_MCP_PUBLIC_URL`: the MCP endpoint based on the staging URL, if configured separately.
- `QKE_REVIEWER_EMAIL`, `QKE_REVIEWER_NAME`, and `QKE_REVIEWER_PASSWORD`: bootstrap reviewer account values, if first-admin bootstrap is required.
- `QKE_IMAGE_TAG`: optional; defaults to `latest`.

Never copy or mount the old PostgreSQL, Redis, or application volumes into this stack.

## Rollout gates

1. Deploy with a temporary Coolify-generated domain.
2. Verify Web, API, MCP, and Redis are healthy.
3. Verify all three application services report SQLite and resolve the same database path.
4. Verify the SQLite file is on the persistent application volume and survives a redeploy.
5. Verify QUL seeding and the Quran reader, API health, MCP health, and a fresh administrator sign-in.
6. Only after acceptance, approve a separate domain cutover.
7. Keep the old PostgreSQL application and its volumes intact throughout the rollback window. Do not delete old storage as part of this rollout.
