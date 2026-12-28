import type { McpDb, McpDbClient, McpDbDriver } from './types.js';

export interface SchemaColumn { name: string; type: string; nullable: boolean; defaultValue: string | null; primaryKeyPosition: number; generated: boolean; ordinalPosition: number; }
export interface SchemaIndex { name: string; unique: boolean; columns: string[]; definition: string | null; }
export interface SchemaForeignKey { columns: string[]; referencedTable: string; referencedColumns: string[]; onUpdate: string; onDelete: string; }
export interface SchemaConstraint { type: string; columns: string[]; definition: string; deferrable: boolean; initiallyDeferred: boolean; }
export interface SchemaObject { name: string; type: 'table' | 'view' | 'materialized_view'; columns: SchemaColumn[]; indexes: SchemaIndex[]; foreignKeys: SchemaForeignKey[]; constraints: SchemaConstraint[]; definition: string | null; }
export interface DatabaseSchemaSnapshot { format: 'qke-schema-snapshot-v1'; driver: McpDbDriver; capturedAt: string; schema: string; objects: SchemaObject[]; triggers: Array<{ name: string; table: string; definition: string | null }>; }
export interface SchemaDifference { object: string; detail: string; source?: unknown; target?: unknown; }
export interface SchemaCompatibilityReport {
  format: 'qke-schema-compatibility-v1'; generatedAt: string; sourceDriver: McpDbDriver; targetDriver: McpDbDriver; compatible: boolean;
  summary: { sourceTables: number; targetTables: number; sourceViews: number; targetViews: number; sourceTriggers: number; targetTriggers: number; blockingDifferences: number; warnings: number; };
  differences: { missingTablesInTarget: string[]; extraTablesInTarget: string[]; missingViewsInTarget: string[]; extraViewsInTarget: string[]; columns: SchemaDifference[]; indexes: SchemaDifference[]; foreignKeys: SchemaDifference[]; constraints: SchemaDifference[]; triggers: SchemaDifference[]; };
  warnings: SchemaDifference[];
}
type Row = Record<string, unknown>;
async function queryRows<T extends Row>(client: McpDbClient, sql: string, values: readonly unknown[] = []): Promise<T[]> { return (await client.query<T>(sql, values)).rows; }
function quoteIdentifier(value: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,254}$/.test(value)) throw new Error('Unsafe schema identifier returned by database catalog.');
  return '"' + value.replace(/"/g, '""') + '"';
}
function str(value: unknown, fallback = ''): string { return value === null || value === undefined ? fallback : String(value); }
function truthy(value: unknown): boolean { return value === true || value === 1 || value === '1' || value === 't' || value === 'true'; }
function normalizeSql(value: string | null): string { return (value ?? '').replace(/["\s]+/g, ' ').trim().replace(/\s+/g, ' ').toLowerCase(); }
function sqliteAffinity(value: string): string {
  const type = value.toUpperCase();
  if (type.includes('INT')) return 'integer';
  if (type.includes('CHAR') || type.includes('CLOB') || type.includes('TEXT')) return 'text';
  if (type.includes('BLOB') || !type.trim()) return 'blob';
  if (type.includes('REAL') || type.includes('FLOA') || type.includes('DOUB')) return 'real';
  return 'numeric';
}
function postgresAffinity(value: string): string {
  const type = value.toLowerCase();
  if (type === 'array') return 'postgres-array';
  if (type.startsWith('user-defined:')) return 'postgres-user-defined';
  if (type.includes('int') || type === 'boolean') return 'integer';
  if (type === 'real' || type === 'double precision') return 'real';
  if (type === 'numeric' || type === 'decimal') return 'numeric';
  if (type === 'bytea') return 'blob';
  return 'text';
}
function affinity(driver: McpDbDriver, column: SchemaColumn): string { return driver === 'sqlite' ? sqliteAffinity(column.type) : postgresAffinity(column.type); }
function stable(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') { const r = value as Record<string, unknown>; return '{' + Object.keys(r).sort().map((k) => JSON.stringify(k) + ':' + stable(r[k])).join(',') + '}'; }
  return JSON.stringify(value);
}
function sorted(values: string[]): string[] { return [...values].sort((a, b) => a.localeCompare(b)); }

async function capturePostgres(client: McpDbClient): Promise<{ objects: SchemaObject[]; triggers: DatabaseSchemaSnapshot['triggers'] }> {
  const objectRows = await queryRows<Row>(client, `
    SELECT c.relname AS name, CASE c.relkind WHEN 'v' THEN 'view' WHEN 'm' THEN 'materialized_view' ELSE 'table' END AS object_type
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m') ORDER BY c.relname`);
  const columnRows = await queryRows<Row>(client, `
    SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default, is_identity, is_generated, ordinal_position
    FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position`);
  const indexRows = await queryRows<Row>(client, `
    SELECT t.relname AS table_name, i.relname AS index_name, ix.indisunique AS is_unique, ix.indisprimary AS is_primary,
      pg_get_indexdef(ix.indexrelid) AS definition,
      ARRAY(SELECT a.attname FROM unnest(ix.indkey) WITH ORDINALITY AS k(attnum,ord)
        JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=k.attnum
        WHERE k.ord <= ix.indnkeyatts ORDER BY k.ord) AS columns
    FROM pg_index ix JOIN pg_class t ON t.oid=ix.indrelid JOIN pg_class i ON i.oid=ix.indexrelid
    JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' ORDER BY t.relname,i.relname`);
  const constraintRows = await queryRows<Row>(client, `
    SELECT t.relname AS table_name, c.conname AS constraint_name, c.contype,
      c.condeferrable, c.condeferred, pg_get_constraintdef(c.oid,true) AS definition,
      ARRAY(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum,ord)
        JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum ORDER BY k.ord) AS columns,
      rn.relname AS referenced_table,
      ARRAY(SELECT ra.attname FROM unnest(c.confkey) WITH ORDINALITY AS k(attnum,ord)
        JOIN pg_attribute ra ON ra.attrelid=c.confrelid AND ra.attnum=k.attnum ORDER BY k.ord) AS referenced_columns
    FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    LEFT JOIN pg_class rn ON rn.oid=c.confrelid
    WHERE n.nspname='public' AND c.contype IN ('p','u','f','c') ORDER BY t.relname,c.conname`);
  const viewRows = await queryRows<Row>(client, `
    SELECT viewname AS name, definition FROM pg_views WHERE schemaname='public'
    UNION ALL SELECT matviewname AS name, definition FROM pg_matviews WHERE schemaname='public'`);
  const triggerRows = await queryRows<Row>(client, `
    SELECT t.tgname AS name, c.relname AS table_name, pg_get_triggerdef(t.oid,true) AS definition
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY c.relname,t.tgname`);
  const objects: SchemaObject[] = objectRows.map((o) => {
    const name = str(o.name);
    const type = str(o.object_type) as SchemaObject['type'];
    const columns: SchemaColumn[] = columnRows.filter((r) => str(r.table_name) === name).map((r) => ({
      name: str(r.column_name), type: str(r.data_type) === 'USER-DEFINED' ? 'USER-DEFINED:' + str(r.udt_name) : str(r.data_type),
      nullable: str(r.is_nullable) === 'YES', defaultValue: r.column_default == null ? null : str(r.column_default),
      primaryKeyPosition: 0, generated: str(r.is_identity) === 'YES' || str(r.is_generated) === 'ALWAYS', ordinalPosition: Number(r.ordinal_position ?? 0)
    }));
    const ownConstraints = constraintRows.filter((r) => str(r.table_name) === name);
    const pk = ownConstraints.find((r) => str(r.contype) === 'p');
    if (pk && Array.isArray(pk.columns)) (pk.columns as unknown[]).forEach((columnName, i) => { const c = columns.find((item) => item.name === String(columnName)); if (c) c.primaryKeyPosition = i + 1; });
    const indexes: SchemaIndex[] = indexRows.filter((r) => str(r.table_name) === name && !truthy(r.is_primary)).map((r) => ({
      name: str(r.index_name), unique: truthy(r.is_unique), columns: Array.isArray(r.columns) ? r.columns.map(String) : [], definition: str(r.definition) || null
    }));
    const foreignKeys: SchemaForeignKey[] = ownConstraints.filter((r) => str(r.contype) === 'f').map((r) => ({
      columns: Array.isArray(r.columns) ? r.columns.map(String) : [], referencedTable: str(r.referenced_table),
      referencedColumns: Array.isArray(r.referenced_columns) ? r.referenced_columns.map(String) : [],
      onUpdate: /ON UPDATE (NO ACTION|SET NULL|SET DEFAULT|CASCADE|RESTRICT)/i.exec(str(r.definition))?.[1]?.toUpperCase() ?? 'NO ACTION', onDelete: /ON DELETE (NO ACTION|SET NULL|SET DEFAULT|CASCADE|RESTRICT)/i.exec(str(r.definition))?.[1]?.toUpperCase() ?? 'NO ACTION'
    }));
    const constraints: SchemaConstraint[] = ownConstraints.filter((r) => str(r.contype) === 'c').map((r) => ({
      type: 'CHECK', columns: Array.isArray(r.columns) ? r.columns.map(String) : [], definition: str(r.definition),
      deferrable: truthy(r.condeferrable), initiallyDeferred: truthy(r.condeferred)
    }));
    return { name, type, columns, indexes, foreignKeys, constraints,
      definition: type === 'view' || type === 'materialized_view' ? str(viewRows.find((r) => str(r.name) === name)?.definition) || null : null };
  });
  return { objects, triggers: triggerRows.map((r) => ({ name: str(r.name), table: str(r.table_name), definition: str(r.definition) || null })) };
}

async function captureSqlite(client: McpDbClient): Promise<{ objects: SchemaObject[]; triggers: DatabaseSchemaSnapshot['triggers'] }> {
  const catalog = await queryRows<Row>(client, `SELECT name,type,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND type IN ('table','view','trigger') ORDER BY type,name`);
  const objects: SchemaObject[] = [];
  for (const item of catalog.filter((r) => str(r.type) !== 'trigger')) {
    const name = str(item.name);
    const type = str(item.type) === 'view' ? 'view' : 'table';
    const columns: SchemaColumn[] = [], indexes: SchemaIndex[] = [], foreignKeys: SchemaForeignKey[] = [], constraints: SchemaConstraint[] = [];
    if (type === 'table') {
      const columnRows = await queryRows<Row>(client, 'PRAGMA table_xinfo(' + quoteIdentifier(name) + ')');
      columnRows.forEach((r) => columns.push({
        name: str(r.name), type: str(r.type), nullable: !truthy(r.notnull) && Number(r.pk ?? 0) === 0,
        defaultValue: r.dflt_value == null ? null : str(r.dflt_value), primaryKeyPosition: Number(r.pk ?? 0),
        generated: Number(r.hidden ?? 0) > 0, ordinalPosition: Number(r.cid ?? 0) + 1
      }));
      const indexRows = await queryRows<Row>(client, 'PRAGMA index_list(' + quoteIdentifier(name) + ')');
      for (const index of indexRows) {
        if (str(index.origin) === 'pk') continue;
        const indexName = str(index.name);
        const info = await queryRows<Row>(client, 'PRAGMA index_info(' + quoteIdentifier(indexName) + ')');
        const definition = catalog.find((r) => str(r.name) === indexName)?.sql;
        indexes.push({ name: indexName, unique: truthy(index.unique), columns: info.map((r) => str(r.name, '(expression)')), definition: str(definition) || null });
      }
      const fkRows = await queryRows<Row>(client, 'PRAGMA foreign_key_list(' + quoteIdentifier(name) + ')');
      const groups = new Map<string, Row[]>();
      for (const row of fkRows) { const key = str(row.id); groups.set(key, [...(groups.get(key) ?? []), row]); }
      for (const group of groups.values()) {
        group.sort((a,b) => Number(a.seq)-Number(b.seq));
        const first = group[0]!;
        foreignKeys.push({ columns: group.map((r) => str(r.from)), referencedTable: str(first.table), referencedColumns: group.map((r) => str(r.to)),
          onUpdate: str(first.on_update, 'NO ACTION').toUpperCase(), onDelete: str(first.on_delete, 'NO ACTION').toUpperCase() });
      }
      const checks = [...str(item.sql).matchAll(/CHECK\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)/gi)];
      checks.forEach((m) => constraints.push({ type: 'CHECK', columns: [], definition: 'CHECK (' + str(m[1]) + ')', deferrable: false, initiallyDeferred: false }));
    }
    objects.push({ name, type, columns, indexes, foreignKeys, constraints, definition: type === 'view' ? str(item.sql) || null : null });
  }
  return { objects, triggers: catalog.filter((r) => str(r.type) === 'trigger').map((r) => ({ name: str(r.name), table: str(r.tbl_name), definition: str(r.sql) || null })) };
}

/** Capture a transactionally consistent schema snapshot without issuing writes. */
export async function captureDatabaseSchema(db: McpDb): Promise<DatabaseSchemaSnapshot> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    if (db.driver === 'postgres') await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const captured = db.driver === 'postgres' ? await capturePostgres(client) : await captureSqlite(client);
    await client.query('COMMIT');
    return { format: 'qke-schema-snapshot-v1', driver: db.driver, capturedAt: new Date().toISOString(),
      schema: db.driver === 'postgres' ? 'public' : 'main', objects: captured.objects, triggers: captured.triggers };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* Preserve original catalog error. */ }
    throw error;
  } finally { client.release(); }
}

function indexSignature(index: SchemaIndex): string { return stable({ unique: index.unique, columns: index.columns.map((c) => c.toLowerCase()) }); }
function foreignKeySignature(key: SchemaForeignKey): string {
  return stable({ columns: key.columns.map((c) => c.toLowerCase()), referencedTable: key.referencedTable.toLowerCase(),
    referencedColumns: key.referencedColumns.map((c) => c.toLowerCase()), onUpdate: key.onUpdate.toUpperCase(), onDelete: key.onDelete.toUpperCase() });
}
function compareSet(object: string, label: string, source: string[], target: string[], out: SchemaDifference[]): void {
  const a = new Set(source), b = new Set(target);
  for (const value of sorted([...a].filter((v) => !b.has(v)))) out.push({ object, detail: label + ' missing in target: ' + value });
  for (const value of sorted([...b].filter((v) => !a.has(v)))) out.push({ object, detail: label + ' extra in target: ' + value });
}

/** Compare captured schemas; dialect-specific defaults and SQL definitions are warnings, not silent equivalence claims. */
export function compareSchemaSnapshots(source: DatabaseSchemaSnapshot, target: DatabaseSchemaSnapshot): SchemaCompatibilityReport {
  const sourceMap = new Map(source.objects.map((o) => [o.name,o])), targetMap = new Map(target.objects.map((o) => [o.name,o]));
  const sourceTables = source.objects.filter((o) => o.type === 'table'), targetTables = target.objects.filter((o) => o.type === 'table');
  const sourceViews = source.objects.filter((o) => o.type !== 'table'), targetViews = target.objects.filter((o) => o.type !== 'table');
  const missingTablesInTarget = sorted(sourceTables.filter((o) => !targetMap.has(o.name)).map((o) => o.name));
  const extraTablesInTarget = sorted(targetTables.filter((o) => !sourceMap.has(o.name)).map((o) => o.name));
  const missingViewsInTarget = sorted(sourceViews.filter((o) => !targetMap.has(o.name)).map((o) => o.name));
  const extraViewsInTarget = sorted(targetViews.filter((o) => !sourceMap.has(o.name)).map((o) => o.name));
  const columns: SchemaDifference[] = [], indexes: SchemaDifference[] = [], foreignKeys: SchemaDifference[] = [], constraints: SchemaDifference[] = [], warnings: SchemaDifference[] = [];
  for (const sourceTable of sourceTables) {
    const targetTable = targetMap.get(sourceTable.name);
    if (!targetTable || targetTable.type !== 'table') continue;
    const a = new Map(sourceTable.columns.map((c) => [c.name,c])), b = new Map(targetTable.columns.map((c) => [c.name,c]));
    compareSet(sourceTable.name, 'column', [...a.keys()], [...b.keys()], columns);
    for (const [name, col] of a) {
      const other = b.get(name); if (!other) continue;
      const fields: Array<[string,unknown,unknown]> = [
        ['type affinity',affinity(source.driver,col),affinity(target.driver,other)],
        ['nullability',col.nullable,other.nullable], ['primary-key position',col.primaryKeyPosition,other.primaryKeyPosition], ['generated status',col.generated,other.generated]
      ];
      for (const [field,left,right] of fields) if (left !== right) columns.push({ object: sourceTable.name+'.'+name, detail: field+' differs', source: left, target: right });
      if (normalizeSql(col.defaultValue) !== normalizeSql(other.defaultValue)) warnings.push({ object: sourceTable.name+'.'+name, detail: 'Default expression differs; review dialect-specific semantics.', source: col.defaultValue, target: other.defaultValue });
    }
    compareSet(sourceTable.name,'index',sourceTable.indexes.map(indexSignature),targetTable.indexes.map(indexSignature),indexes);
    compareSet(sourceTable.name,'foreign key',sourceTable.foreignKeys.map(foreignKeySignature),targetTable.foreignKeys.map(foreignKeySignature),foreignKeys);
    compareSet(sourceTable.name,'check constraint',sourceTable.constraints.map((c) => normalizeSql(c.definition)),targetTable.constraints.map((c) => normalizeSql(c.definition)),constraints);
  }
  for (const view of sourceViews) {
    const other = targetMap.get(view.name);
    if (other && normalizeSql(view.definition) !== normalizeSql(other.definition)) warnings.push({ object: view.name, detail: 'View definition differs; verify SQL semantics manually.', source: view.definition, target: other.definition });
  }
  const triggerDifferences: SchemaDifference[] = [];
  compareSet('database','trigger',source.triggers.map((t) => t.name+'@'+t.table),target.triggers.map((t) => t.name+'@'+t.table),triggerDifferences);
  for (const trigger of source.triggers) {
    const other = target.triggers.find((t) => t.name === trigger.name && t.table === trigger.table);
    if (other && normalizeSql(trigger.definition) !== normalizeSql(other.definition)) warnings.push({ object: trigger.name, detail: 'Trigger definition differs; verify SQL semantics manually.', source: trigger.definition, target: other.definition });
  }
  for (const item of constraints) warnings.push({ ...item, detail: 'Check constraint requires semantic review across SQL dialects: ' + item.detail });
  const blocking = missingTablesInTarget.length+extraTablesInTarget.length+missingViewsInTarget.length+extraViewsInTarget.length+columns.length+indexes.length+foreignKeys.length+triggerDifferences.length;
  return {
    format: 'qke-schema-compatibility-v1', generatedAt: new Date().toISOString(), sourceDriver: source.driver, targetDriver: target.driver, compatible: blocking === 0,
    summary: { sourceTables: sourceTables.length,targetTables: targetTables.length,sourceViews: sourceViews.length,targetViews: targetViews.length,
      sourceTriggers: source.triggers.length,targetTriggers: target.triggers.length,blockingDifferences: blocking,warnings: warnings.length },
    differences: { missingTablesInTarget,extraTablesInTarget,missingViewsInTarget,extraViewsInTarget,columns,indexes,foreignKeys,constraints,triggers: triggerDifferences }, warnings
  };
}

export async function createSchemaCompatibilityReport(sourceDb: McpDb, targetDb: McpDb) {
  if (sourceDb === targetDb) throw new Error('Source and target must be separate database connections.');
  const [source,target] = await Promise.all([captureDatabaseSchema(sourceDb),captureDatabaseSchema(targetDb)]);
  return { source,target,report: compareSchemaSnapshots(source,target) };
}
