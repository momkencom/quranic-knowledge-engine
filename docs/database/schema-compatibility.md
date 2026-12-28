# Database schema compatibility report

The MCP package exports a read-only schema comparison utility from
\`apps/mcp/src/database-schema-compatibility.ts\`.

## API

- \`captureDatabaseSchema(db)\` captures one database schema using a dedicated client.
- \`compareSchemaSnapshots(source, target)\` compares two previously captured snapshots.
- \`createSchemaCompatibilityReport(sourceDb, targetDb)\` captures both databases and returns the snapshots plus the comparison report.

The source and target must be separate database connections. The helper does not create tables,
alter schemas, copy rows, or change database configuration.

## Consistency and safety

- PostgreSQL inspection runs in a \`REPEATABLE READ, READ ONLY\` transaction on one checked-out
  \`pg\` client. All catalog queries use that same client until commit/rollback.
- SQLite inspection uses one transaction and catalog/PRAGMA reads only.
- Client release is guaranteed, and failed inspections roll back.
- The report is advisory. It never performs writes and is not a migration or cutover command.

## Compared objects

The report includes public PostgreSQL / main SQLite tables, views and materialized views;
columns and coarse cross-engine type affinity; nullability; primary-key positions; generated
columns; indexes; foreign keys; CHECK constraints; and triggers.

Blocking differences include missing/extra tables or views, column shape differences, index
differences, foreign-key differences, and missing/extra triggers.

Dialect-specific default expressions, CHECK expressions, and view/trigger definitions are
reported as warnings because textual SQL comparison cannot establish semantic equivalence
between PostgreSQL and SQLite. Review these warnings before any migration.

## Known scope limits

This is a schema-structure check, not a complete database portability proof. It does not yet
compare row data, sequences/identity sequence state, extensions, roles/grants, RLS policies,
functions/procedures, collations, or every PostgreSQL-specific index/operator feature. Type
affinity comparison is intentionally coarse; custom PostgreSQL types and arrays are flagged
as distinct rather than assumed portable.

Before using the report for a real migration, initialize the SQLite target with the intended
application schema, capture both databases in a controlled maintenance window, review every
warning, and separately validate row counts, checksums, foreign keys, and application behavior.
Do not point production traffic at a new SQLite file until data transfer and rollback have
been tested against a verified backup.
