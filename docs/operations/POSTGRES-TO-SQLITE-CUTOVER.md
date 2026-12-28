# PostgreSQL-to-SQLite Production Cutover Runbook

## Status and scope

This is an operator runbook, not an executable data migration. The application currently has separate PostgreSQL and SQLite schema/bootstrap paths, but the repository does not provide a verified, complete PostgreSQL-to-SQLite exporter/importer. Do not treat a Compose change, a SQLite boot, or a successful health check as a data migration.

The production deployment must remain on PostgreSQL until every gate below is satisfied and the operator explicitly approves the cutover window.

## Non-negotiable safety rules

- Never point the production web/API/MCP services at a new empty SQLite file while expecting existing PostgreSQL records to appear there.
- Do not run `npm run data:merge:qul` or `npm run data:seed:hafs` as a substitute for migrating live operational data. Those commands rebuild/seed selected source datasets; they do not copy users, roles, sessions, review decisions, audit history, OAuth clients/tokens, API keys, tool policies, or all curated/admin changes from PostgreSQL.
- Do not use `pg_dump` output as SQLite input. PostgreSQL DDL, types, sequences, JSONB, constraints, and SQL syntax require explicit transformation.
- Preserve the original PostgreSQL database and its backups until the SQLite deployment has passed acceptance and the rollback period has expired.
- Never copy plaintext credentials or tokens into migration reports. Migrate only stored hashes and required metadata.

## Phase 0 — Inventory (read-only)

Record the following from the live PostgreSQL database using read-only credentials:

1. PostgreSQL server/version, database size, table inventory, row counts, index inventory, constraints, and migration versions.
2. Row counts and integrity samples for every application-owned table, including:
   - QUL datasets and records, canonical verses and word occurrences;
   - topics, similar ayahs, mutashabihat, divisions, and curated collections;
   - users, roles, permissions, user-role mappings, bookmarks, and sessions;
   - morphology datasets, analyses, review events, license events, and source references;
   - MCP API-key hashes, OAuth clients/codes/tokens, tool policies, confirmations, and audit logs;
   - import batches, source metadata, and schema-migration history.
3. Identify PostgreSQL-only objects and every table/column without a direct SQLite equivalent.
4. Capture a timestamped baseline report and checksums for approved immutable source bundles.

Do not export production data until the inventory and data classification have been reviewed.

## Phase 1 — Backup and restore proof

1. Take a consistent PostgreSQL backup using the hosting provider's supported backup mechanism.
2. Store the backup outside the application container and outside the database volume; encrypt it and restrict access.
3. Record the backup identifier, timestamp, size, checksum, and retention deadline.
4. Restore that backup into an isolated PostgreSQL instance.
5. Run schema, row-count, and application smoke checks against the restored copy.

A backup that has not been restored and checked is not a verified rollback point.

## Phase 2 — Build and verify the migration utility

Before production use, implement a dedicated, repeatable migration utility with:

- explicit table/column mapping from the live PostgreSQL schema to the canonical SQLite schema;
- deterministic ordering that respects foreign keys;
- type conversion rules for UUID/text, booleans, timestamps, JSON/JSONB, numeric values, and nullable fields;
- preservation of primary keys, unique constraints, and relationship identifiers;
- bounded batches and resumable checkpoints;
- transaction boundaries and a non-destructive dry-run mode;
- redacted logs and a machine-readable migration manifest;
- source and destination row counts, per-table checksums, orphan checks, duplicate checks, and domain-specific invariants;
- a final report that fails closed if any required table is missing or any count/checksum differs.

The utility must not silently skip unsupported columns, rows, constraints, or tables. Any intentional exclusion requires an approved written rationale and a separately preserved export.

## Phase 3 — Rehearsal on an isolated copy

1. Restore the production backup into an isolated PostgreSQL source.
2. Create a fresh SQLite destination using the exact production image and volume mount path.
3. Apply the canonical SQLite schema and migrations before loading data.
4. Run the migration utility; then run SQLite integrity checks, foreign-key checks, and all per-table comparisons.
5. Run application-level acceptance tests for reader/search, topics, similar ayahs, mutashabihat, divisions, collections, admin CRUD, reviewer workflows, licensing, MCP authentication, OAuth, and audit history.
6. Exercise concurrent web/API/MCP reads and writes against the same SQLite file using separate processes and the production filesystem/volume driver.
7. Repeat the rehearsal from a fresh destination to prove repeatability and idempotency.

A passing unit test or a single-process adapter test is not a substitute for this rehearsal.

## Phase 4 — Cutover approval and execution

Proceed only after all prior gates pass and the owner approves a maintenance window.

1. Announce maintenance and stop writes at the application layer.
2. Stop or block all web/API/MCP writers; confirm no background importer or admin process can write.
3. Take a final consistent PostgreSQL backup and record its identifier/checksum.
4. Run the final delta/full migration into the prepared SQLite volume.
5. Require a zero-difference validation report for all in-scope tables and domain invariants.
6. Deploy the SQLite Compose stack with an explicitly verified persistent volume mounted at `/app/data` and `SQLITE_PATH=/app/data/qke.sqlite`.
7. Confirm all three services report the same database driver and resolved file path, and that the file is on the persistent volume.
8. Run authenticated read/write smoke tests and verify the resulting records are visible across web, API, and MCP.
9. Re-enable traffic only after acceptance checks pass.

Do not delete, rename, or overwrite the PostgreSQL database or its volume during cutover.

## Phase 5 — Rollback

Rollback immediately if migration validation, service health, cross-service visibility, or acceptance checks fail.

1. Keep application writes disabled.
2. Stop the SQLite web/API/MCP services to prevent further writes.
3. Restore the prior PostgreSQL Compose configuration and the verified PostgreSQL backup if required.
4. Explicitly set `DATABASE_DRIVER=postgres` and the correct `DATABASE_URL`; verify the deployment is using PostgreSQL before enabling traffic.
5. Run the PostgreSQL health and application smoke checks.
6. Re-enable traffic only after confirming the expected data state.

If any writes were accepted on SQLite after cutover, preserve that SQLite file and produce a separate reconciliation plan before returning to PostgreSQL. Do not discard post-cutover writes.

## Current blockers

- No complete, verified PostgreSQL-to-SQLite migration utility exists in the repository.
- No production data inventory, destination parity report, or restore rehearsal has been supplied.
- The shared SQLite volume has not been proven with three independent production service processes on the target Coolify storage.
- Production currently reports PostgreSQL; this runbook does not change production configuration or data.

## Completion criteria

The cutover is complete only when the migration manifest proves table-level parity, application acceptance tests pass, all three services use the same persistent SQLite file, a rollback point remains available, and the owner has approved ending the rollback window.
