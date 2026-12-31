import { SqliteDatabase } from '@qke/database';

/**
 * Additive SQLite equivalent of the Quranic Themes persistence migrations.
 * Existing QUL/source/Quran tables are deliberately left untouched.
 */
export async function ensureSqliteThemesSchema(database: SqliteDatabase): Promise<void> {
  database.exec(`
    CREATE TABLE IF NOT EXISTS qke_schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS knowledge_claims (
      id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
      subject_type TEXT NOT NULL,
      subject_id TEXT,
      predicate TEXT NOT NULL,
      object_type TEXT,
      object_id TEXT,
      object_value TEXT,
      claim_kind TEXT NOT NULL,
      methodology TEXT,
      confidence REAL CHECK (confidence BETWEEN 0 AND 1),
      review_status TEXT NOT NULL DEFAULT 'draft'
        CHECK (review_status IN ('draft','under_review','approved','rejected','superseded')),
      valid_from TEXT,
      valid_to TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK (object_id IS NOT NULL OR object_value IS NOT NULL)
    );

    CREATE TABLE IF NOT EXISTS claim_reviews (
      id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
      claim_id TEXT NOT NULL REFERENCES knowledge_claims(id) ON DELETE RESTRICT,
      reviewer_label TEXT NOT NULL,
      decision TEXT NOT NULL CHECK (decision IN ('approve','reject','request_changes','comment')),
      rationale TEXT NOT NULL,
      reviewed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS qke_theme_nodes (
      id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
      parent_id TEXT REFERENCES qke_theme_nodes(id) ON DELETE RESTRICT,
      slug TEXT NOT NULL UNIQUE,
      node_kind TEXT NOT NULL DEFAULT 'theme'
        CHECK (node_kind IN ('domain','category','theme','concept','other')),
      definition TEXT,
      scope_note TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft','under_review','published','retired')),
      created_by TEXT,
      updated_by TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS qke_theme_labels (
      id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
      theme_id TEXT NOT NULL REFERENCES qke_theme_nodes(id) ON DELETE CASCADE,
      locale TEXT NOT NULL DEFAULT 'ar',
      label TEXT NOT NULL,
      normalized_label TEXT NOT NULL,
      label_type TEXT NOT NULL DEFAULT 'preferred'
        CHECK (label_type IN ('preferred','alternate','transliteration','keyword')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(theme_id, locale, normalized_label, label_type)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_qke_theme_preferred_label
      ON qke_theme_labels(theme_id, locale) WHERE label_type='preferred';
    CREATE INDEX IF NOT EXISTS idx_qke_theme_labels_lookup
      ON qke_theme_labels(locale, normalized_label);

    CREATE TABLE IF NOT EXISTS qke_theme_relations (
      id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
      subject_theme_id TEXT NOT NULL REFERENCES qke_theme_nodes(id) ON DELETE RESTRICT,
      relation_type TEXT NOT NULL CHECK (relation_type IN (
        'related_to','overlaps_with','contrasts_with','prerequisite_for',
        'part_of','manifestation_of','cause_of','result_of'
      )),
      object_theme_id TEXT NOT NULL REFERENCES qke_theme_nodes(id) ON DELETE RESTRICT,
      evidence_note TEXT NOT NULL,
      claim_id TEXT NOT NULL REFERENCES knowledge_claims(id) ON DELETE RESTRICT,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK(subject_theme_id <> object_theme_id),
      UNIQUE(subject_theme_id, relation_type, object_theme_id, claim_id)
    );

    CREATE TABLE IF NOT EXISTS qke_theme_assignments (
      id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
      theme_id TEXT NOT NULL REFERENCES qke_theme_nodes(id) ON DELETE RESTRICT,
      verse_id TEXT NOT NULL REFERENCES quran_verses(id) ON DELETE RESTRICT,
      span_start_word INTEGER,
      span_end_word INTEGER,
      assertion_kind TEXT NOT NULL CHECK(assertion_kind IN ('explicit','implicit')),
      evidence_note TEXT NOT NULL,
      annotation_method TEXT NOT NULL DEFAULT 'human'
        CHECK(annotation_method IN ('human','llm_suggested','imported_original')),
      confidence REAL CHECK(confidence BETWEEN 0 AND 1),
      claim_id TEXT NOT NULL UNIQUE REFERENCES knowledge_claims(id) ON DELETE RESTRICT,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK(
        (span_start_word IS NULL AND span_end_word IS NULL) OR
        (span_start_word IS NOT NULL AND span_end_word IS NOT NULL
          AND span_start_word > 0 AND span_end_word >= span_start_word)
      )
    );

    CREATE TABLE IF NOT EXISTS qke_theme_node_events (
      id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
      theme_id TEXT NOT NULL REFERENCES qke_theme_nodes(id) ON DELETE RESTRICT,
      event_type TEXT NOT NULL CHECK(event_type IN ('created','updated','status_changed')),
      actor_ref TEXT,
      request_id TEXT NOT NULL DEFAULT (gen_random_uuid()),
      before_state TEXT,
      after_state TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS qke_theme_assignment_events (
      id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
      assignment_id TEXT NOT NULL REFERENCES qke_theme_assignments(id) ON DELETE RESTRICT,
      event_type TEXT NOT NULL CHECK(event_type IN ('created','submitted','approved','rejected','returned','superseded','commented')),
      actor_ref TEXT,
      note TEXT,
      event_payload TEXT NOT NULL DEFAULT '{}',
      request_id TEXT NOT NULL DEFAULT (gen_random_uuid()),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS qke_theme_editorial_events (
      id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
      subject_type TEXT NOT NULL CHECK(subject_type IN ('label','relation')),
      subject_id TEXT NOT NULL,
      theme_id TEXT NOT NULL REFERENCES qke_theme_nodes(id) ON DELETE RESTRICT,
      event_type TEXT NOT NULL CHECK(event_type IN ('created','updated','deleted','submitted','approved','rejected','superseded')),
      actor_ref TEXT,
      request_id TEXT NOT NULL DEFAULT (gen_random_uuid()),
      before_state TEXT,
      after_state TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_qke_theme_nodes_parent_order
      ON qke_theme_nodes(parent_id,sort_order,slug);
    CREATE INDEX IF NOT EXISTS idx_qke_theme_nodes_status_kind
      ON qke_theme_nodes(status,node_kind);
    CREATE INDEX IF NOT EXISTS idx_qke_theme_relations_subject
      ON qke_theme_relations(subject_theme_id,relation_type);
    CREATE INDEX IF NOT EXISTS idx_qke_theme_relations_object
      ON qke_theme_relations(object_theme_id,relation_type);
    CREATE INDEX IF NOT EXISTS idx_qke_theme_assignments_theme_verse
      ON qke_theme_assignments(theme_id,verse_id);
    CREATE INDEX IF NOT EXISTS idx_qke_theme_assignments_verse
      ON qke_theme_assignments(verse_id,theme_id);
    CREATE INDEX IF NOT EXISTS idx_qke_theme_assignments_span
      ON qke_theme_assignments(verse_id,span_start_word,span_end_word)
      WHERE span_start_word IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_qke_theme_assignment_events_assignment
      ON qke_theme_assignment_events(assignment_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_qke_theme_node_events_theme_time
      ON qke_theme_node_events(theme_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_qke_theme_editorial_events_theme_time
      ON qke_theme_editorial_events(theme_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_qke_theme_editorial_events_subject
      ON qke_theme_editorial_events(subject_type,subject_id,created_at DESC);

    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_hierarchy_guard
    BEFORE UPDATE OF parent_id ON qke_theme_nodes
    WHEN NEW.parent_id IS NOT NULL
    BEGIN
      SELECT CASE WHEN NEW.parent_id=NEW.id
        THEN RAISE(ABORT,'A theme node cannot be its own parent.') END;
      SELECT CASE WHEN EXISTS (
        WITH RECURSIVE descendants(id) AS (
          SELECT id FROM qke_theme_nodes WHERE parent_id=NEW.id
          UNION
          SELECT child.id FROM qke_theme_nodes child
          JOIN descendants parent_node ON child.parent_id=parent_node.id
        )
        SELECT 1 FROM descendants WHERE id=NEW.parent_id
      ) THEN RAISE(ABORT,'Theme hierarchy cycle detected.') END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_node_event_insert
    AFTER INSERT ON qke_theme_nodes
    BEGIN
      INSERT INTO qke_theme_node_events(theme_id,event_type,actor_ref,request_id,after_state)
      VALUES(NEW.id,'created',COALESCE(NEW.updated_by,NEW.created_by,qke_actor_ref()),qke_request_id(),
        json_object('id',NEW.id,'parent_id',NEW.parent_id,'slug',NEW.slug,'node_kind',NEW.node_kind,
          'definition',NEW.definition,'scope_note',NEW.scope_note,'sort_order',NEW.sort_order,
          'status',NEW.status,'created_by',NEW.created_by,'updated_by',NEW.updated_by));
    END;

    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_node_event_update
    AFTER UPDATE ON qke_theme_nodes
    BEGIN
      INSERT INTO qke_theme_node_events(theme_id,event_type,actor_ref,request_id,before_state,after_state)
      VALUES(NEW.id,CASE WHEN OLD.status<>NEW.status THEN 'status_changed' ELSE 'updated' END,
        COALESCE(NEW.updated_by,NEW.created_by,OLD.updated_by,OLD.created_by,qke_actor_ref()),qke_request_id(),
        json_object('id',OLD.id,'parent_id',OLD.parent_id,'slug',OLD.slug,'status',OLD.status),
        json_object('id',NEW.id,'parent_id',NEW.parent_id,'slug',NEW.slug,'status',NEW.status));
    END;

    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_node_events_immutable_update
    BEFORE UPDATE ON qke_theme_node_events BEGIN SELECT RAISE(ABORT,'Theme node events are append-only.'); END;
    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_node_events_immutable_delete
    BEFORE DELETE ON qke_theme_node_events BEGIN SELECT RAISE(ABORT,'Theme node events are append-only.'); END;
    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_assignment_events_immutable_update
    BEFORE UPDATE ON qke_theme_assignment_events BEGIN SELECT RAISE(ABORT,'Theme assignment events are append-only.'); END;
    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_assignment_events_immutable_delete
    BEFORE DELETE ON qke_theme_assignment_events BEGIN SELECT RAISE(ABORT,'Theme assignment events are append-only.'); END;
    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_editorial_events_immutable_update
    BEFORE UPDATE ON qke_theme_editorial_events BEGIN SELECT RAISE(ABORT,'Theme editorial events are append-only.'); END;
    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_editorial_events_immutable_delete
    BEFORE DELETE ON qke_theme_editorial_events BEGIN SELECT RAISE(ABORT,'Theme editorial events are append-only.'); END;

    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_label_audit_insert
    AFTER INSERT ON qke_theme_labels BEGIN
      INSERT INTO qke_theme_editorial_events(subject_type,subject_id,theme_id,event_type,actor_ref,request_id,after_state)
      VALUES('label',NEW.id,NEW.theme_id,COALESCE(qke_event_type(),'created'),qke_actor_ref(),qke_request_id(),
        json_object('locale',NEW.locale,'label',NEW.label,'label_type',NEW.label_type));
    END;
    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_label_audit_update
    AFTER UPDATE ON qke_theme_labels BEGIN
      INSERT INTO qke_theme_editorial_events(subject_type,subject_id,theme_id,event_type,actor_ref,request_id,before_state,after_state)
      VALUES('label',NEW.id,NEW.theme_id,COALESCE(qke_event_type(),'updated'),qke_actor_ref(),qke_request_id(),
        json_object('locale',OLD.locale,'label',OLD.label,'label_type',OLD.label_type),
        json_object('locale',NEW.locale,'label',NEW.label,'label_type',NEW.label_type));
    END;
    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_label_audit_delete
    AFTER DELETE ON qke_theme_labels BEGIN
      INSERT INTO qke_theme_editorial_events(subject_type,subject_id,theme_id,event_type,actor_ref,request_id,before_state)
      VALUES('label',OLD.id,OLD.theme_id,COALESCE(qke_event_type(),'deleted'),qke_actor_ref(),qke_request_id(),
        json_object('locale',OLD.locale,'label',OLD.label,'label_type',OLD.label_type));
    END;
    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_relation_audit_insert
    AFTER INSERT ON qke_theme_relations BEGIN
      INSERT INTO qke_theme_editorial_events(subject_type,subject_id,theme_id,event_type,actor_ref,request_id,after_state)
      VALUES('relation',NEW.id,NEW.subject_theme_id,COALESCE(qke_event_type(),'created'),qke_actor_ref(),qke_request_id(),
        json_object('relation_type',NEW.relation_type,'object_theme_id',NEW.object_theme_id,'claim_id',NEW.claim_id));
    END;
    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_relation_audit_update
    AFTER UPDATE ON qke_theme_relations BEGIN
      INSERT INTO qke_theme_editorial_events(subject_type,subject_id,theme_id,event_type,actor_ref,request_id,before_state,after_state)
      VALUES('relation',NEW.id,NEW.subject_theme_id,COALESCE(qke_event_type(),'updated'),qke_actor_ref(),qke_request_id(),
        json_object('relation_type',OLD.relation_type,'object_theme_id',OLD.object_theme_id,'claim_id',OLD.claim_id),
        json_object('relation_type',NEW.relation_type,'object_theme_id',NEW.object_theme_id,'claim_id',NEW.claim_id));
    END;
    CREATE TRIGGER IF NOT EXISTS trg_qke_theme_relation_audit_delete
    AFTER DELETE ON qke_theme_relations BEGIN
      INSERT INTO qke_theme_editorial_events(subject_type,subject_id,theme_id,event_type,actor_ref,request_id,before_state)
      VALUES('relation',OLD.id,OLD.subject_theme_id,COALESCE(qke_event_type(),'deleted'),qke_actor_ref(),qke_request_id(),
        json_object('relation_type',OLD.relation_type,'object_theme_id',OLD.object_theme_id,'claim_id',OLD.claim_id));
    END;

    INSERT INTO qke_schema_migrations(version)
    VALUES('025_quranic_themes_sqlite')
    ON CONFLICT(version) DO NOTHING;
  `);

  database.exec(`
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
`);

  const rbac = await database.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('qke_roles','qke_permissions','qke_role_permissions')"
  );
  if (rbac.rows.length === 3) {
    database.exec(`
      INSERT OR IGNORE INTO qke_permissions(id,permission_key,description) VALUES
        (gen_random_uuid(),'qke.themes.read','Read published Quranic themes and annotations'),
        (gen_random_uuid(),'qke.themes.manage','Create and edit draft Quranic themes and annotations'),
        (gen_random_uuid(),'qke.themes.review','Review Quranic themes and annotations'),
        (gen_random_uuid(),'qke.themes.admin','Administer Quranic themes and annotations');
      INSERT OR IGNORE INTO qke_role_permissions(role_id,permission_id)
      SELECT r.id,p.id FROM qke_roles r CROSS JOIN qke_permissions p
      WHERE (p.permission_key IN ('qke.themes.read','qke.themes.manage') AND r.role_key IN
        ('qke_reviewer','qke_senior_reviewer','qke_administrator','morphology_reviewer','senior_morphology_reviewer'))
        OR (p.permission_key='qke.themes.review' AND r.role_key IN ('qke_senior_reviewer','qke_administrator','senior_morphology_reviewer'))
        OR (p.permission_key='qke.themes.admin' AND r.role_key='qke_administrator');
    `);
  }
}
