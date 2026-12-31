import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool, type QueryResultRow } from 'pg';

export type DbDriver = 'sqlite' | 'postgres';

export interface DbQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbClient {
  driver: DbDriver;
  query<T = Record<string, unknown>>(text: string, values?: readonly unknown[]): Promise<DbQueryResult<T>>;
  release(): void;
}

export interface QkeDb {
  readonly driver: DbDriver;
  query<T = Record<string, unknown>>(text: string, values?: readonly unknown[]): Promise<DbQueryResult<T>>;
  connect(): Promise<DbClient>;
  health(): Promise<boolean>;
  withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T>;
}

interface SqliteStmt {
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number | bigint };
}

interface SqliteDbHandle {
  exec(sql: string): void;
  prepare(sql: string): SqliteStmt;
  close(): void;
}

function loadSqliteModule(): { DatabaseSync: new (filename: string) => SqliteDbHandle } {
  const proc = process as unknown as {
    getBuiltinModule?: (id: string) => { DatabaseSync?: new (filename: string) => SqliteDbHandle } | undefined;
  };
  const builtin = proc.getBuiltinModule?.('node:sqlite');
  if (builtin?.DatabaseSync) {
    return builtin as { DatabaseSync: new (filename: string) => SqliteDbHandle };
  }
  throw new Error('Built-in node:sqlite module is unavailable in this runtime. Node.js 22+ is required.');
}

export function resolveDbDriver(env: NodeJS.ProcessEnv = process.env): DbDriver {
  const explicit = env.DATABASE_DRIVER?.trim().toLowerCase();
  if (explicit === 'sqlite') return 'sqlite';
  if (explicit === 'postgres' || explicit === 'postgresql') return 'postgres';
  const url = env.DATABASE_URL?.trim() ?? '';
  if (env.NODE_ENV === 'production' && (url.startsWith('postgres://') || url.startsWith('postgresql://'))) {
    return 'postgres';
  }
  return 'sqlite';
}

export function resolveSqliteFilePath(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.SQLITE_PATH?.trim();
  const cwd = process.cwd();
  const repoRoot = cwd.endsWith(path.join('apps', 'web')) ? path.resolve(cwd, '..', '..') : cwd;
  if (configured) {
    if (path.isAbsolute(configured)) return configured;
    const fromRepoRoot = path.resolve(repoRoot, configured);
    if (fs.existsSync(fromRepoRoot)) return fromRepoRoot;
    const fromCwd = path.resolve(cwd, configured);
    if (fs.existsSync(fromCwd)) return fromCwd;
    return fromRepoRoot;
  }
  const webDbPath = path.join(repoRoot, 'apps', 'web', 'data', 'qke-dev.sqlite');
  if (fs.existsSync(webDbPath)) return webDbPath;
  return path.join(repoRoot, 'data', 'qke-dev.sqlite');
}

function toSqliteParams(sql: string, values: readonly unknown[]): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  const converted = sql.replace(/\$(\d+)(::[a-zA-Z0-9_[\]]+)?/g, (_m, idxStr: string) => {
    const raw = values[Number.parseInt(idxStr, 10) - 1];
    if (typeof raw === 'boolean') params.push(raw ? 1 : 0);
    else if (raw instanceof Date) params.push(raw.toISOString());
    else if (raw !== null && raw !== undefined && typeof raw === 'object') params.push(JSON.stringify(raw));
    else params.push(raw ?? null);
    return '?';
  });
  return { sql: converted, params };
}

const SQLITE_SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS qke_roles (
  id TEXT PRIMARY KEY,
  role_key TEXT NOT NULL UNIQUE,
  description TEXT
);

CREATE TABLE IF NOT EXISTS qke_permissions (
  id TEXT PRIMARY KEY,
  permission_key TEXT NOT NULL UNIQUE,
  description TEXT
);

CREATE TABLE IF NOT EXISTS qke_role_permissions (
  role_id TEXT NOT NULL REFERENCES qke_roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES qke_permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS qke_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  last_login_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_user_roles (
  user_id TEXT NOT NULL REFERENCES qke_users(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES qke_roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS qke_auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES qke_users(id) ON DELETE CASCADE,
  token_sha256 TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_seen_at TEXT,
  user_agent TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_auth_login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  attempted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  source_url TEXT,
  license_identifier TEXT,
  license_url TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_references (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  locator TEXT,
  chapter TEXT,
  section TEXT
);

CREATE TABLE IF NOT EXISTS claim_sources (
  claim_id TEXT NOT NULL,
  source_reference_id TEXT NOT NULL REFERENCES source_references(id) ON DELETE CASCADE,
  support_type TEXT NOT NULL DEFAULT 'supports',
  note TEXT,
  PRIMARY KEY (claim_id, source_reference_id)
);

CREATE TABLE IF NOT EXISTS import_batches (
  id TEXT PRIMARY KEY,
  source_id TEXT,
  source_filename TEXT,
  source_sha256 TEXT,
  importer_version TEXT,
  status TEXT NOT NULL,
  report TEXT NOT NULL DEFAULT '{}',
  created_at TEXT,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS quran_verses (
  id TEXT PRIMARY KEY,
  surah_number INTEGER NOT NULL,
  ayah_number INTEGER NOT NULL,
  text_original TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_search_verse_documents (
  import_batch_id TEXT NOT NULL,
  source_record_key TEXT NOT NULL,
  surah_number INTEGER NOT NULL,
  ayah_number INTEGER NOT NULL,
  text_original TEXT NOT NULL,
  normalized_text TEXT NOT NULL,
  PRIMARY KEY (import_batch_id, source_record_key)
);

CREATE TABLE IF NOT EXISTS quran_word_occurrences (
  id TEXT PRIMARY KEY,
  import_batch_id TEXT,
  source_record_key TEXT,
  verse_id TEXT REFERENCES quran_verses(id),
  position INTEGER NOT NULL,
  source_text TEXT NOT NULL,
  canonical_occurrence_key TEXT
);

CREATE TABLE IF NOT EXISTS qke_search_word_documents (
  import_batch_id TEXT NOT NULL,
  source_record_key TEXT NOT NULL,
  surah_number INTEGER NOT NULL,
  ayah_number INTEGER NOT NULL,
  word_position INTEGER NOT NULL,
  text_original TEXT NOT NULL,
  normalized_text TEXT NOT NULL,
  PRIMARY KEY (import_batch_id, source_record_key)
);

CREATE TABLE IF NOT EXISTS roots (
  id TEXT PRIMARY KEY,
  root_text TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS lemmas (
  id TEXT PRIMARY KEY,
  lemma_text TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS qke_morphology_source_datasets (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
  dataset_key TEXT NOT NULL UNIQUE,
  dataset_version TEXT NOT NULL,
  license_status TEXT NOT NULL DEFAULT 'pending' CHECK (license_status IN ('pending', 'approved', 'restricted', 'rejected')),
  commercial_use_allowed INTEGER NOT NULL DEFAULT 0 CHECK (commercial_use_allowed IN (0, 1)),
  redistribution_allowed INTEGER NOT NULL DEFAULT 0 CHECK (redistribution_allowed IN (0, 1)),
  license_reviewed_at TEXT,
  license_reviewed_by TEXT,
  license_reviewed_by_user_id TEXT,
  license_review_note TEXT,
  license_review_rationale TEXT,
  terms_url TEXT,
  terms_snapshot TEXT,
  file_sha256 TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_morphology_license_events (
  id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES qke_morphology_source_datasets(id) ON DELETE RESTRICT,
  previous_status TEXT,
  new_status TEXT NOT NULL CHECK (new_status IN ('approved', 'restricted', 'rejected')),
  commercial_use_allowed INTEGER NOT NULL CHECK (commercial_use_allowed IN (0, 1)),
  redistribution_allowed INTEGER NOT NULL CHECK (redistribution_allowed IN (0, 1)),
  terms_url TEXT NOT NULL,
  terms_snapshot TEXT NOT NULL,
  reviewer_user_id TEXT,
  reviewer_label TEXT NOT NULL,
  rationale TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS word_analyses (
  id TEXT PRIMARY KEY,
  word_occurrence_id TEXT NOT NULL REFERENCES quran_word_occurrences(id) ON DELETE CASCADE,
  lemma_id TEXT REFERENCES lemmas(id),
  root_id TEXT REFERENCES roots(id),
  part_of_speech TEXT,
  features TEXT,
  review_status TEXT NOT NULL DEFAULT 'unreviewed' CHECK (review_status IN ('unreviewed', 'suggested', 'reviewed', 'rejected')),
  source_claim_id TEXT,
  source_dataset_id TEXT REFERENCES qke_morphology_source_datasets(id),
  source_record_key TEXT,
  source_analysis_key TEXT,
  source_version TEXT,
  confidence REAL,
  analysis_payload_sha256 TEXT,
  reviewed_at TEXT,
  reviewed_by TEXT,
  review_rationale TEXT
);

CREATE TABLE IF NOT EXISTS qke_morphology_review_events (
  id TEXT PRIMARY KEY,
  analysis_id TEXT NOT NULL REFERENCES word_analyses(id) ON DELETE RESTRICT,
  previous_status TEXT,
  new_status TEXT NOT NULL CHECK (new_status IN ('reviewed', 'rejected')),
  reviewer_user_id TEXT,
  reviewer_label TEXT NOT NULL,
  rationale TEXT NOT NULL,
  source_reference_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_pattern_collections (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title_ar TEXT NOT NULL,
  title_en TEXT,
  description TEXT,
  collection_kind TEXT NOT NULL,
  matching_strategy TEXT NOT NULL DEFAULT 'manual',
  pattern_original TEXT NOT NULL,
  pattern_normalized TEXT,
  token_count INTEGER,
  generation_method TEXT NOT NULL DEFAULT 'manual',
  generation_version TEXT,
  review_status TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'under_review', 'approved', 'published', 'rejected', 'retired')),
  parent_collection_id TEXT REFERENCES qke_pattern_collections(id) ON DELETE CASCADE,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS qke_pattern_collection_verses (
  collection_id TEXT NOT NULL REFERENCES qke_pattern_collections(id) ON DELETE CASCADE,
  import_batch_id TEXT NOT NULL,
  source_record_key TEXT NOT NULL,
  surah_number INTEGER NOT NULL,
  ayah_number INTEGER NOT NULL,
  match_excerpt TEXT,
  match_metadata TEXT NOT NULL DEFAULT '{}',
  position INTEGER NOT NULL,
  PRIMARY KEY (collection_id, position)
);

CREATE TABLE IF NOT EXISTS qke_pattern_collection_qul_verses (
  collection_id TEXT NOT NULL REFERENCES qke_pattern_collections(id) ON DELETE CASCADE,
  dataset_key TEXT NOT NULL REFERENCES qke_qul_datasets(dataset_key) ON DELETE RESTRICT,
  record_key TEXT NOT NULL,
  surah_number INTEGER NOT NULL,
  ayah_number INTEGER NOT NULL,
  match_excerpt TEXT,
  match_metadata TEXT NOT NULL DEFAULT '{}',
  position INTEGER NOT NULL,
  PRIMARY KEY (collection_id, position)
);

CREATE TABLE IF NOT EXISTS qke_reading_bookmarks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES qke_users(id) ON DELETE CASCADE,
  surah_number INTEGER NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
  ayah_number INTEGER NOT NULL CHECK (ayah_number >= 1),
  note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, surah_number, ayah_number)
);

CREATE TABLE IF NOT EXISTS qke_mcp_api_keys (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  owner_user_id TEXT NOT NULL REFERENCES qke_users(id) ON DELETE CASCADE,
  key_prefix TEXT NOT NULL,
  key_sha256 TEXT NOT NULL UNIQUE,
  token_kind TEXT NOT NULL DEFAULT 'api_key' CHECK (token_kind IN ('api_key', 'bearer_pat')),
  scopes_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'revoked')),
  expires_at TEXT,
  last_used_at TEXT,
  revoked_at TEXT,
  created_by_user_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mcp_oauth_clients (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL UNIQUE,
  client_name TEXT NOT NULL,
  client_type TEXT NOT NULL DEFAULT 'public' CHECK (client_type IN ('public', 'confidential')),
  client_secret_sha256 TEXT,
  redirect_uris_json TEXT NOT NULL DEFAULT '[]',
  grant_types_json TEXT NOT NULL DEFAULT '["authorization_code","refresh_token"]',
  allowed_scopes_json TEXT NOT NULL DEFAULT '["quran:read","search:read","collections:read"]',
  registration_source TEXT NOT NULL DEFAULT 'admin' CHECK (registration_source IN ('admin', 'dcr', 'cimd')),
  metadata_url TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'revoked')),
  created_by_user_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mcp_oauth_codes (
  code_sha256 TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES qke_users(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  resource TEXT,
  code_challenge TEXT NOT NULL,
  code_challenge_method TEXT NOT NULL DEFAULT 'S256',
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mcp_oauth_tokens (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL,
  token_type TEXT NOT NULL CHECK (token_type IN ('access', 'refresh')),
  token_sha256 TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL,
  user_id TEXT REFERENCES qke_users(id) ON DELETE CASCADE,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  resource TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  replaced_by_token_id TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mcp_tool_policies (
  tool_name TEXT PRIMARY KEY,
  domain TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  requires_confirmation INTEGER NOT NULL DEFAULT 0 CHECK (requires_confirmation IN (0, 1)),
  rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
  updated_by_user_id TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mcp_confirmations (
  id TEXT PRIMARY KEY,
  token_sha256 TEXT NOT NULL UNIQUE,
  actor_user_id TEXT,
  actor_label TEXT,
  client_name TEXT,
  tool_name TEXT NOT NULL,
  args_json TEXT NOT NULL,
  preview_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'executed', 'cancelled', 'expired')),
  result_json TEXT,
  expires_at TEXT NOT NULL,
  resolved_by_user_id TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mcp_audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_label TEXT,
  auth_method TEXT NOT NULL,
  client_name TEXT,
  tool_name TEXT NOT NULL,
  action_kind TEXT NOT NULL DEFAULT 'tool_call',
  scopes_json TEXT NOT NULL DEFAULT '[]',
  input_summary_json TEXT NOT NULL DEFAULT '{}',
  outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'denied', 'dry_run', 'error')),
  error_message TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mushaf_display_manifest (
  dataset_key TEXT PRIMARY KEY,
  source_filename TEXT NOT NULL,
  source_sha256 TEXT NOT NULL,
  woff2_sha256 TEXT NOT NULL,
  ttf_sha256 TEXT NOT NULL,
  verse_count INTEGER NOT NULL CHECK (verse_count = 6236),
  surah_count INTEGER NOT NULL CHECK (surah_count = 114),
  page_count INTEGER NOT NULL CHECK (page_count = 604),
  juz_count INTEGER NOT NULL CHECK (juz_count = 30),
  license_label TEXT NOT NULL,
  license_status TEXT NOT NULL DEFAULT 'approved_non_commercial_unmodified',
  seeded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mushaf_display_verses (
  surah_number INTEGER NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
  ayah_number INTEGER NOT NULL CHECK (ayah_number >= 1),
  row_id INTEGER NOT NULL UNIQUE CHECK (row_id BETWEEN 1 AND 6236),
  jozz INTEGER NOT NULL CHECK (jozz BETWEEN 1 AND 30),
  page INTEGER NOT NULL CHECK (page BETWEEN 1 AND 604),
  line_start INTEGER NOT NULL CHECK (line_start BETWEEN 1 AND 15),
  line_end INTEGER NOT NULL CHECK (line_end BETWEEN line_start AND 15),
  sura_name_ar TEXT NOT NULL,
  sura_name_en TEXT NOT NULL,
  aya_text TEXT NOT NULL,
  aya_text_emlaey TEXT NOT NULL,
  source_sha256 TEXT NOT NULL,
  PRIMARY KEY (surah_number, ayah_number)
);

CREATE TABLE IF NOT EXISTS qke_qul_datasets (
  dataset_key TEXT PRIMARY KEY,
  resource_path TEXT NOT NULL,
  source_url TEXT NOT NULL,
  license_label TEXT NOT NULL,
  license_url TEXT,
  license_status TEXT NOT NULL CHECK (license_status IN ('approved','review_required','permission_required')),
  imported INTEGER NOT NULL DEFAULT 0 CHECK (imported IN (0, 1)),
  record_count INTEGER NOT NULL DEFAULT 0 CHECK (record_count >= 0),
  source_sha256 TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  imported_at TEXT
);

CREATE TABLE IF NOT EXISTS qke_qul_records (
  dataset_key TEXT NOT NULL REFERENCES qke_qul_datasets(dataset_key) ON DELETE RESTRICT,
  record_key TEXT NOT NULL,
  record_kind TEXT NOT NULL CHECK (record_kind IN (
    'verse_text','word_text','verse_metadata','surah_metadata','division',
    'morphology','topic','similarity','mutashabihat','theme','other'
  )),
  edition_key TEXT,
  surah_number INTEGER CHECK (surah_number IS NULL OR (surah_number BETWEEN 1 AND 114)),
  ayah_number INTEGER CHECK (ayah_number IS NULL OR ayah_number > 0),
  word_position INTEGER CHECK (word_position IS NULL OR word_position > 0),
  text_original TEXT,
  text_search TEXT,
  parent_key TEXT,
  payload TEXT NOT NULL,
  PRIMARY KEY (dataset_key, record_key)
);

CREATE TABLE IF NOT EXISTS qke_topics (
  id TEXT PRIMARY KEY,
  topic_id INTEGER UNIQUE,
  name_en TEXT NOT NULL,
  name_ar TEXT,
  parent_id INTEGER,
  thematic_parent_id INTEGER,
  ontology_parent_id INTEGER,
  description_clean TEXT,
  wiki_link TEXT,
  is_thematic INTEGER NOT NULL DEFAULT 0 CHECK (is_thematic IN (0, 1)),
  is_ontology INTEGER NOT NULL DEFAULT 0 CHECK (is_ontology IN (0, 1)),
  ayahs_json TEXT NOT NULL DEFAULT '[]',
  related_topics_json TEXT NOT NULL DEFAULT '[]',
  source_dataset_key TEXT,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_similar_ayahs (
  id TEXT PRIMARY KEY,
  verse_key TEXT NOT NULL,
  surah_number INTEGER NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
  ayah_number INTEGER NOT NULL CHECK (ayah_number >= 1),
  matched_ayah_key TEXT NOT NULL,
  matched_surah_number INTEGER NOT NULL CHECK (matched_surah_number BETWEEN 1 AND 114),
  matched_ayah_number INTEGER NOT NULL CHECK (matched_ayah_number >= 1),
  matched_words_count INTEGER NOT NULL DEFAULT 0,
  coverage INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  match_words_json TEXT NOT NULL DEFAULT '[]',
  source_dataset_key TEXT,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (verse_key, matched_ayah_key)
);

CREATE TABLE IF NOT EXISTS qke_mutashabihat_phrases (
  id TEXT PRIMARY KEY,
  phrase_key TEXT NOT NULL UNIQUE,
  source_verse_key TEXT NOT NULL,
  word_from INTEGER NOT NULL DEFAULT 1,
  word_to INTEGER NOT NULL DEFAULT 1,
  surahs_count INTEGER NOT NULL DEFAULT 1,
  ayahs_count INTEGER NOT NULL DEFAULT 1,
  occurrences_count INTEGER NOT NULL DEFAULT 1,
  ayah_ranges_json TEXT NOT NULL DEFAULT '{}',
  label_ar TEXT,
  notes TEXT,
  source_dataset_key TEXT,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_quran_divisions (
  id TEXT PRIMARY KEY,
  division_type TEXT NOT NULL CHECK (division_type IN ('juz','hizb','manzil','rub','ruku','sajda')),
  division_number INTEGER NOT NULL CHECK (division_number >= 1),
  surah_ruku_number INTEGER,
  sajdah_type TEXT CHECK (sajdah_type IS NULL OR sajdah_type IN ('optional','required')),
  verses_count INTEGER NOT NULL DEFAULT 0,
  first_verse_key TEXT NOT NULL,
  last_verse_key TEXT NOT NULL,
  verse_mapping_json TEXT NOT NULL DEFAULT '{}',
  notes TEXT,
  source_dataset_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (division_type, division_number)
);

CREATE TABLE IF NOT EXISTS qke_curated_themes (
  id TEXT PRIMARY KEY,
  theme_text TEXT NOT NULL,
  surah_number INTEGER NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
  ayah_from INTEGER NOT NULL CHECK (ayah_from >= 1),
  ayah_to INTEGER NOT NULL CHECK (ayah_to >= ayah_from),
  keywords TEXT NOT NULL DEFAULT '',
  total_ayahs INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  source_dataset_key TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_admin_settings (
  setting_key TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('general','reader','security','corpus','mcp','custom')),
  value_type TEXT NOT NULL CHECK (value_type IN ('string','number','boolean','json')),
  value_json TEXT NOT NULL,
  description_en TEXT NOT NULL DEFAULT '',
  description_ar TEXT NOT NULL DEFAULT '',
  is_builtin INTEGER NOT NULL DEFAULT 0 CHECK (is_builtin IN (0, 1)),
  updated_by_user_id TEXT,
  updated_by_label TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_admin_setting_events (
  id TEXT PRIMARY KEY,
  setting_key TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('update','create_custom','update_custom','delete_custom','reset','import')),
  previous_value_json TEXT,
  new_value_json TEXT,
  actor_user_id TEXT,
  actor_label TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);


CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES topics(id) ON DELETE RESTRICT,
  slug TEXT NOT NULL UNIQUE,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired'))
);
CREATE INDEX IF NOT EXISTS idx_topics_parent_status ON topics(parent_id,status);

CREATE TABLE IF NOT EXISTS entity_types (
  id TEXT PRIMARY KEY,
  type_key TEXT NOT NULL UNIQUE,
  name_ar TEXT NOT NULL,
  name_en TEXT
);
CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY,
  entity_type_id TEXT NOT NULL REFERENCES entity_types(id) ON DELETE RESTRICT,
  canonical_name TEXT NOT NULL,
  description TEXT,
  authority_status TEXT NOT NULL DEFAULT 'proposed'
    CHECK (authority_status IN ('proposed','reviewed','approved','disputed','retired'))
);
CREATE INDEX IF NOT EXISTS idx_entities_authority_name ON entities(authority_status,canonical_name);

CREATE TABLE IF NOT EXISTS chronology_schemes (
  id TEXT PRIMARY KEY,
  scheme_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  source_reference_id TEXT REFERENCES source_references(id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS chronology_claims (
  id TEXT PRIMARY KEY,
  scheme_id TEXT NOT NULL REFERENCES chronology_schemes(id) ON DELETE CASCADE,
  surah_number INTEGER NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
  claimed_order INTEGER NOT NULL CHECK (claimed_order > 0),
  claim_id TEXT NOT NULL,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_chronology_scheme_order ON chronology_claims(scheme_id,claimed_order);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  report_type TEXT NOT NULL,
  report_text TEXT,
  source_reference_id TEXT NOT NULL REFERENCES source_references(id) ON DELETE RESTRICT,
  metadata TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS report_verse_links (
  report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  verse_id TEXT NOT NULL REFERENCES quran_verses(id) ON DELETE RESTRICT,
  link_type TEXT NOT NULL,
  claim_id TEXT NOT NULL,
  PRIMARY KEY (report_id,verse_id,link_type)
);
CREATE INDEX IF NOT EXISTS idx_report_verse_links_verse ON report_verse_links(verse_id,report_id);

CREATE INDEX IF NOT EXISTS idx_login_attempts_email ON qke_auth_login_attempts(email_hash, attempted_at);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip ON qke_auth_login_attempts(ip_hash, attempted_at);
CREATE INDEX IF NOT EXISTS idx_license_events_dataset ON qke_morphology_license_events(dataset_id, created_at);
CREATE INDEX IF NOT EXISTS idx_review_events_analysis ON qke_morphology_review_events(analysis_id, created_at);
CREATE INDEX IF NOT EXISTS idx_search_verses_surah ON qke_search_verse_documents(surah_number, ayah_number);
CREATE INDEX IF NOT EXISTS idx_search_words_surah ON qke_search_word_documents(surah_number, ayah_number, word_position);
CREATE INDEX IF NOT EXISTS idx_quran_verses_surah ON quran_verses(surah_number, ayah_number);
CREATE INDEX IF NOT EXISTS idx_quran_words_lookup ON quran_word_occurrences(import_batch_id, source_record_key);
CREATE INDEX IF NOT EXISTS idx_word_analyses_occurrence_review ON word_analyses(word_occurrence_id, review_status);
CREATE INDEX IF NOT EXISTS idx_word_analyses_root_review ON word_analyses(root_id, review_status) WHERE root_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reading_bookmarks_user ON qke_reading_bookmarks(user_id, surah_number, ayah_number);
CREATE INDEX IF NOT EXISTS idx_mcp_api_keys_owner ON qke_mcp_api_keys(owner_user_id, status);
CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_family ON qke_mcp_oauth_tokens(family_id, token_type);
CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_client ON qke_mcp_oauth_tokens(client_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_mcp_confirmations_status ON qke_mcp_confirmations(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_mcp_audit_created ON qke_mcp_audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_mcp_audit_tool ON qke_mcp_audit_logs(tool_name, outcome);
CREATE INDEX IF NOT EXISTS idx_mushaf_display_page ON qke_mushaf_display_verses(page, line_start, surah_number, ayah_number);
CREATE INDEX IF NOT EXISTS idx_mushaf_display_jozz ON qke_mushaf_display_verses(jozz, surah_number, ayah_number);
CREATE INDEX IF NOT EXISTS idx_qul_records_verse ON qke_qul_records(dataset_key, record_kind, surah_number, ayah_number);
CREATE INDEX IF NOT EXISTS idx_qul_records_word ON qke_qul_records(dataset_key, record_kind, surah_number, ayah_number, word_position);
CREATE INDEX IF NOT EXISTS idx_qke_topics_status ON qke_topics(status, name_en);
CREATE INDEX IF NOT EXISTS idx_qke_topics_parent ON qke_topics(parent_id);
CREATE INDEX IF NOT EXISTS idx_qke_similar_verse ON qke_similar_ayahs(surah_number, ayah_number, score DESC);
CREATE INDEX IF NOT EXISTS idx_qke_mutashabihat_source ON qke_mutashabihat_phrases(source_verse_key, occurrences_count DESC);
CREATE INDEX IF NOT EXISTS idx_qke_divisions_type ON qke_quran_divisions(division_type, division_number);
CREATE INDEX IF NOT EXISTS idx_qke_curated_themes_surah ON qke_curated_themes(surah_number, ayah_from);
CREATE INDEX IF NOT EXISTS idx_qke_admin_settings_category ON qke_admin_settings(category, setting_key);
CREATE INDEX IF NOT EXISTS idx_qke_admin_setting_events_created ON qke_admin_setting_events(created_at DESC);
`;

function seedRbacSqlite(db: SqliteDbHandle) {
  const roles = [
    ['00000000-0000-4000-8000-000000000001', 'qke_administrator', 'Administrator with license and review permissions'],
    ['00000000-0000-4000-8000-000000000002', 'qke_senior_reviewer', 'Senior scholarly reviewer with decision rights'],
    ['00000000-0000-4000-8000-000000000003', 'qke_reviewer', 'Read-only scholarly reviewer']
  ] as const;
  const perms = [
    ['00000000-0000-4000-8100-000000000001', 'qke.morphology.review.read', 'Read morphology review queue and provenance'],
    ['00000000-0000-4000-8100-000000000002', 'qke.morphology.review.decide', 'Approve or reject morphology analyses'],
    ['00000000-0000-4000-8100-000000000003', 'qke.morphology.license.review', 'Review morphology source licenses and audit trail'],
    ['00000000-0000-4000-8100-000000000004', 'qke.quran.import', 'Validate and import verified Quran JSON archives'],
    ['00000000-0000-4000-8100-000000000005', 'qke.users.manage', 'Manage reviewer accounts, status, and role assignments'],
    ['00000000-0000-4000-8100-000000000006', 'qke.mcp.manage', 'Manage MCP server credentials, OAuth 2.1 clients, tool policies, and confirmations'],
    ['00000000-0000-4000-8100-000000000007', 'qke.audit.read', 'Read immutable MCP audit logs and governance events']
  ] as const;
  const rolePerms = [
    ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8100-000000000001'],
    ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8100-000000000002'],
    ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8100-000000000003'],
    ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8100-000000000004'],
    ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8100-000000000005'],
    ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8100-000000000006'],
    ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8100-000000000007'],
    ['00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8100-000000000001'],
    ['00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8100-000000000002'],
    ['00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8100-000000000001']
  ] as const;
  const insertRole = db.prepare('INSERT OR IGNORE INTO qke_roles (id, role_key, description) VALUES (?, ?, ?)');
  for (const r of roles) insertRole.run(...r);
  const insertPerm = db.prepare('INSERT OR IGNORE INTO qke_permissions (id, permission_key, description) VALUES (?, ?, ?)');
  for (const p of perms) insertPerm.run(...p);
  const insertRp = db.prepare('INSERT OR IGNORE INTO qke_role_permissions (role_id, permission_id) VALUES (?, ?)');
  for (const rp of rolePerms) insertRp.run(...rp);
}

function ensureSqliteMigrations(db: SqliteDbHandle) {
  const cols = db.prepare('PRAGMA table_info(import_batches)').all() as Array<{ name: string }>;
  const existing = new Set(cols.map((c) => c.name));
  const additions: Array<[string, string]> = [
    ['source_id', 'TEXT'],
    ['source_filename', 'TEXT'],
    ['source_sha256', 'TEXT'],
    ['importer_version', 'TEXT'],
    ['report', "TEXT NOT NULL DEFAULT '{}'"],
    ['created_at', 'TEXT']
  ];
  for (const [name, def] of additions) {
    if (!existing.has(name)) {
      db.exec(`ALTER TABLE import_batches ADD COLUMN ${name} ${def}`);
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_import_batches_sha ON import_batches(source_sha256)');

  const pcCols = db.prepare('PRAGMA table_info(qke_pattern_collections)').all() as Array<{ name: string }>;
  const pcExisting = new Set(pcCols.map((c) => c.name));
  const pcAdditions: Array<[string, string]> = [
    ['pattern_normalized', 'TEXT'],
    ['token_count', 'INTEGER'],
    ['generation_method', "TEXT NOT NULL DEFAULT 'manual'"],
    ['generation_version', 'TEXT'],
    ['parent_collection_id', 'TEXT REFERENCES qke_pattern_collections(id) ON DELETE CASCADE'],
    ['metadata', "TEXT NOT NULL DEFAULT '{}'"],
    ['created_at', 'TEXT'],
    ['updated_at', 'TEXT']
  ];
  for (const [name, def] of pcAdditions) {
    if (!pcExisting.has(name)) {
      db.exec(`ALTER TABLE qke_pattern_collections ADD COLUMN ${name} ${def}`);
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_qke_pattern_collections_parent ON qke_pattern_collections(parent_collection_id)');

  const pcvCols = db.prepare('PRAGMA table_info(qke_pattern_collection_verses)').all() as Array<{ name: string }>;
  const pcvExisting = new Set(pcvCols.map((c) => c.name));
  if (!pcvExisting.has('match_metadata')) {
    db.exec("ALTER TABLE qke_pattern_collection_verses ADD COLUMN match_metadata TEXT NOT NULL DEFAULT '{}'");
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS qke_pattern_collection_qul_verses (
      collection_id TEXT NOT NULL REFERENCES qke_pattern_collections(id) ON DELETE CASCADE,
      dataset_key TEXT NOT NULL REFERENCES qke_qul_datasets(dataset_key) ON DELETE RESTRICT,
      record_key TEXT NOT NULL,
      surah_number INTEGER NOT NULL,
      ayah_number INTEGER NOT NULL,
      match_excerpt TEXT,
      match_metadata TEXT NOT NULL DEFAULT '{}',
      position INTEGER NOT NULL,
      PRIMARY KEY (collection_id, position)
    );
    CREATE INDEX IF NOT EXISTS idx_qke_pattern_qul_verses_location
      ON qke_pattern_collection_qul_verses(surah_number, ayah_number);
  `);
}

function createSqliteAdapter(filePath: string): QkeDb {
  if (filePath !== ':memory:') {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  const sqliteModule = loadSqliteModule();
  const handle = new sqliteModule.DatabaseSync(filePath);
  handle.exec(SQLITE_SCHEMA);
  ensureSqliteMigrations(handle);
  seedRbacSqlite(handle);

  const runQuery = async <T = Record<string, unknown>>(text: string, values: readonly unknown[] = []): Promise<DbQueryResult<T>> => {
    const trimmed = text.trim();
    const upper = trimmed.toUpperCase();
    if (upper === 'BEGIN' || upper === 'BEGIN IMMEDIATE' || upper === 'COMMIT' || upper === 'ROLLBACK') {
      handle.exec(trimmed);
      return { rows: [], rowCount: 0 };
    }
    const { sql, params } = toSqliteParams(text, values);
    const stmt = handle.prepare(sql);
    const returnsRows =
      upper.startsWith('SELECT') ||
      upper.startsWith('WITH') ||
      upper.startsWith('PRAGMA') ||
      /\bRETURNING\b/i.test(sql);
    if (returnsRows) {
      const rows = stmt.all(...params) as T[];
      return { rows, rowCount: rows.length };
    }
    const info = stmt.run(...params);
    return { rows: [], rowCount: Number(info.changes ?? 0) };
  };

  const client: DbClient = { driver: 'sqlite', query: runQuery, release: () => {} };

  return {
    driver: 'sqlite',
    query: runQuery,
    connect: async () => client,
    health: async () => {
      const r = await runQuery<{ ok: number }>('SELECT 1 AS ok');
      return r.rows[0]?.ok === 1;
    },
    withTransaction: async <T>(fn: (c: DbClient) => Promise<T>): Promise<T> => {
      handle.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(client);
        handle.exec('COMMIT');
        return result;
      } catch (error) {
        try {
          handle.exec('ROLLBACK');
        } catch {
          // already rolled back
        }
        throw error;
      }
    }
  };
}

function createPostgresAdapter(): QkeDb {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL is required when DATABASE_DRIVER=postgres.');
  }
  const pool = new Pool({
    connectionString,
    max: Number(process.env.DB_POOL_MAX ?? 15),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: 'qke-web-api'
  });
  pool.on('error', (error) => {
    process.stderr.write(`[qke-db] idle client error: ${error.name}\n`);
  });

  const adapter: QkeDb = {
    driver: 'postgres',
    query: async <T = Record<string, unknown>>(text: string, values: readonly unknown[] = []): Promise<DbQueryResult<T>> => {
      const result = await pool.query<T & QueryResultRow>(text, [...values]);
      return { rows: result.rows as T[], rowCount: result.rowCount ?? result.rows.length };
    },
    connect: async (): Promise<DbClient> => {
      const pgClient = await pool.connect();
      return {
        driver: 'postgres',
        query: async <T = Record<string, unknown>>(text: string, values: readonly unknown[] = []) => {
          const result = await pgClient.query<T & QueryResultRow>(text, [...values]);
          return { rows: result.rows as T[], rowCount: result.rowCount ?? result.rows.length };
        },
        release: () => pgClient.release()
      };
    },
    health: async () => {
      const r = await pool.query('SELECT 1 AS ok');
      return r.rows[0]?.ok === 1;
    },
    withTransaction: async <T>(fn: (c: DbClient) => Promise<T>): Promise<T> => {
      const client = await adapter.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // already rolled back
        }
        throw error;
      } finally {
        client.release();
      }
    }
  };
  return adapter;
}

const globalForQke = globalThis as unknown as { __qkeDb?: QkeDb };

export function getDb(): QkeDb {
  if (!globalForQke.__qkeDb) {
    const driver = resolveDbDriver();
    globalForQke.__qkeDb = driver === 'postgres' ? createPostgresAdapter() : createSqliteAdapter(resolveSqliteFilePath());
  }
  return globalForQke.__qkeDb;
}

export function newUuid(): string {
  return crypto.randomUUID();
}
