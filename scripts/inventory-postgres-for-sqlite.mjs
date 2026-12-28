import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

const EXCLUDED_SCHEMAS = new Set(['pg_catalog', 'information_schema']);

export function quoteIdentifier(identifier) {
  if (typeof identifier !== 'string' || identifier.length === 0 || identifier.includes('\0')) {
    throw new TypeError('A non-empty SQL identifier is required.');
  }
  return '"' + identifier.replaceAll('"', '""') + '"';
}

export function parseInventoryOptions(argv = []) {
  const exactCounts = argv.includes('--exact-counts');
  const unknown = argv.filter((arg) => arg !== '--exact-counts');
  if (unknown.length) throw new Error(`Unknown option(s): ${unknown.join(', ')}`);
  return { exactCounts };
}

export async function collectPostgresInventory(client, { exactCounts = false } = {}) {
  await client.query('BEGIN READ ONLY');
  try {
    const server = await client.query(`
      SELECT current_setting('server_version') AS server_version,
             current_database() AS database_name,
             current_schema() AS current_schema,
             pg_database_size(current_database())::text AS database_size_bytes
    `);

    const tableResult = await client.query(`
      SELECT n.nspname AS schema_name,
             c.relname AS table_name,
             c.relkind AS relation_kind,
             GREATEST(c.reltuples, 0)::bigint::text AS estimated_rows,
             pg_total_relation_size(c.oid)::text AS total_size_bytes
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p')
        AND n.nspname <> ALL($1::text[])
        AND n.nspname NOT LIKE 'pg_toast%'
      ORDER BY n.nspname, c.relname
    `, [[...EXCLUDED_SCHEMAS]]);

    const tables = [];
    for (const relation of tableResult.rows) {
      const qualified = `${quoteIdentifier(relation.schema_name)}.${quoteIdentifier(relation.table_name)}`;
      const [columns, constraints, indexes] = await Promise.all([
        client.query(`
          SELECT a.attname AS column_name,
                 format_type(a.atttypid, a.atttypmod) AS data_type,
                 a.attnotnull AS not_null,
                 pg_get_expr(ad.adbin, ad.adrelid) AS default_expression,
                 a.attidentity AS identity_kind,
                 a.attgenerated AS generated_kind
          FROM pg_attribute a
          LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
          WHERE a.attrelid = to_regclass(format('%I.%I', $1, $2)) AND a.attnum > 0 AND NOT a.attisdropped
          ORDER BY a.attnum
        `, [relation.schema_name, relation.table_name]),
        client.query(`
          SELECT con.conname AS constraint_name,
                 con.contype AS constraint_type,
                 pg_get_constraintdef(con.oid, true) AS definition
          FROM pg_constraint con
          WHERE con.conrelid = to_regclass(format('%I.%I', $1, $2))
          ORDER BY con.conname
        `, [relation.schema_name, relation.table_name]),
        client.query(`
          SELECT indexname, indexdef
          FROM pg_indexes
          WHERE schemaname = $1 AND tablename = $2
          ORDER BY indexname
        `, [relation.schema_name, relation.table_name])
      ]);

      let rowCount = null;
      if (exactCounts) {
        const count = await client.query(`SELECT count(*)::text AS row_count FROM ${qualified}`);
        rowCount = count.rows[0].row_count;
      }

      tables.push({
        schema: relation.schema_name,
        name: relation.table_name,
        relation_kind: relation.relation_kind === 'p' ? 'partitioned' : 'table',
        estimated_rows: relation.estimated_rows,
        exact_rows: rowCount,
        total_size_bytes: relation.total_size_bytes,
        columns: columns.rows,
        constraints: constraints.rows,
        indexes: indexes.rows
      });
    }

    const [sequences, views, materializedViews, triggers, routines, enumTypes, extensions, policies] = await Promise.all([
      client.query(`
        SELECT schemaname AS schema_name, sequencename AS sequence_name, data_type
        FROM pg_sequences
        WHERE schemaname <> ALL($1::text[])
        ORDER BY schemaname, sequencename
      `, [[...EXCLUDED_SCHEMAS]]),
      client.query(`
        SELECT schemaname AS schema_name, viewname AS view_name
        FROM pg_views
        WHERE schemaname <> ALL($1::text[])
        ORDER BY schemaname, viewname
      `, [[...EXCLUDED_SCHEMAS]]),
      client.query(`
        SELECT schemaname AS schema_name, matviewname AS view_name
        FROM pg_matviews
        WHERE schemaname <> ALL($1::text[])
        ORDER BY schemaname, matviewname
      `, [[...EXCLUDED_SCHEMAS]]),
      client.query(`
        SELECT trigger_schema AS schema_name, trigger_name, event_object_table AS table_name
        FROM information_schema.triggers
        WHERE trigger_schema <> ALL($1::text[])
        ORDER BY trigger_schema, event_object_table, trigger_name
      `, [[...EXCLUDED_SCHEMAS]]),
      client.query(`
        SELECT n.nspname AS schema_name, p.proname AS routine_name
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname <> ALL($1::text[])
        ORDER BY n.nspname, p.proname
      `, [[...EXCLUDED_SCHEMAS]]),
      client.query(`
        SELECT n.nspname AS schema_name, t.typname AS type_name
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typtype = 'e' AND n.nspname <> ALL($1::text[])
        ORDER BY n.nspname, t.typname
      `, [[...EXCLUDED_SCHEMAS]]),
      client.query(`
        SELECT extname AS extension_name FROM pg_extension ORDER BY extname
      `),
      client.query(`
        SELECT schemaname AS schema_name, tablename AS table_name, policyname AS policy_name
        FROM pg_policies
        WHERE schemaname <> ALL($1::text[])
        ORDER BY schemaname, tablename, policyname
      `, [[...EXCLUDED_SCHEMAS]])
    ]);

    const migrationTable = await client.query(`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = current_schema() AND table_name = 'qke_schema_migrations'
      ) AS present
    `);
    let migrations = [];
    if (migrationTable.rows[0]?.present) {
      const versions = await client.query(
        'SELECT version, applied_at::text AS applied_at FROM qke_schema_migrations ORDER BY version'
      );
      migrations = versions.rows;
    }

    await client.query('COMMIT');
    return {
      inventory_version: 1,
      generated_at: new Date().toISOString(),
      mode: exactCounts ? 'exact-counts' : 'catalog-estimates',
      server: server.rows[0],
      table_count: tables.length,
      tables,
      sequences: sequences.rows,
      views: views.rows,
      materialized_views: materializedViews.rows,
      triggers: triggers.rows,
      routines: routines.rows,
      enum_types: enumTypes.rows,
      extensions: extensions.rows,
      row_level_security_policies: policies.rows,
      schema_migrations: { present: Boolean(migrationTable.rows[0]?.present), applied: migrations }
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

export async function runInventory(env = process.env, argv = process.argv.slice(2)) {
  const driver = (env.DATABASE_DRIVER ?? '').trim().toLowerCase();
  if (!['postgres', 'postgresql'].includes(driver)) {
    throw new Error('Set DATABASE_DRIVER=postgres to run this read-only PostgreSQL inventory.');
  }
  const connectionString = (env.DATABASE_URL ?? '').trim();
  if (!connectionString) throw new Error('DATABASE_URL is required.');
  const options = parseInventoryOptions(argv);
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 5000,
    statement_timeout: 30000,
    application_name: 'qke-sqlite-migration-inventory'
  });
  try {
    const client = await pool.connect();
    try {
      const inventory = await collectPostgresInventory(client, options);
      process.stdout.write(`${JSON.stringify(inventory, null, 2)}\n`);
      return inventory;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runInventory().catch((error) => {
    process.stderr.write(`[qke-inventory] ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
