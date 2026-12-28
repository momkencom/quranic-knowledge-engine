# Deploying Midad (QKE) with Docker Compose & Coolify

The default production deployment uses **SQLite as its primary database**. PostgreSQL is an optional alternative for production and is selected only when the operator explicitly chooses the PostgreSQL Compose file and sets `DATABASE_DRIVER=postgres`.

## 1. Coolify Resource Setup

1. Create a Docker Compose resource in Coolify connected to this GitHub repository (`main` branch).
2. For the default SQLite deployment, set the Compose file path to `docker-compose.coolify.yml`.
3. Assign your public domain to the `web` service on port `3000`. Optionally expose MCP on port `3100` or use the built-in `/mcp` route.

The default Compose stack mounts the same persistent `qke_appdata` volume at `/app/data` for web, API, and MCP. All three services use `/app/data/qke.sqlite`; this avoids separate databases per service and keeps data across container replacements. Do not mount separate SQLite files for these services.

## 2. Required Coolify Environment Variables

Configure these in Coolify's Environment Variables panel; never commit secrets:

- `QKE_MCP_TOKEN_PEPPER` (64+ character random hex/base64 secret)
- `APP_URL` (public application URL)
- `QKE_MCP_PUBLIC_URL` (same as APP_URL unless MCP has its own public domain)

Optional initial administrator bootstrap:

- `QKE_REVIEWER_EMAIL`
- `QKE_REVIEWER_PASSWORD`
- `QKE_REVIEWER_NAME`

SQLite is selected by default in both development and production. The Compose file explicitly sets `DATABASE_DRIVER=sqlite` and `SQLITE_PATH=/app/data/qke.sqlite`. No PostgreSQL service or PostgreSQL credentials are required for this default deployment.

## 3. Optional PostgreSQL Production Deployment

If you deliberately choose PostgreSQL for a production installation:

1. In Coolify, choose the alternate Compose file path `docker-compose.coolify.postgres.yml`.
2. Configure `POSTGRES_DB` (default `qke`), `POSTGRES_USER` (default `qke`), and a strong `POSTGRES_PASSWORD`.
3. The alternate stack explicitly sets `DATABASE_DRIVER=postgres` for web, API, and MCP, starts PostgreSQL with a health check, and runs the PostgreSQL migrations at web startup.

A PostgreSQL `DATABASE_URL` by itself does **not** switch the application to PostgreSQL. The explicit driver selection is required. The application does not silently fall back to SQLite or PostgreSQL if the selected database is unavailable.

## 4. Automatic Deployment

1. In Coolify, copy the resource's Deploy Webhook URL and create a Deploy API Token.
2. In GitHub Settings → Secrets and variables → Actions, configure `COOLIFY_WEBHOOK_URL` and `COOLIFY_TOKEN`, matching the deployment workflow's required secret names.
3. A successful CI run on `main` builds and publishes the immutable GHCR image before the deployment workflow triggers Coolify.

## 5. SQLite Operations

- Keep the `qke_appdata` volume persistent and include it in backups.
- Back up the SQLite database using SQLite's online backup mechanism or a quiesced copy of the database and its WAL files.
- Do not share one SQLite database file across hosts or mount it on storage that does not provide reliable SQLite locking semantics.
- SQLite WAL mode supports concurrent readers and serializes writers; keep write transactions short.
