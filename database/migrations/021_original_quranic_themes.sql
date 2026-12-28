BEGIN;

-- Original Midad theme ontology. This is additive: legacy QUL tables and
-- qke_curated_themes remain untouched and are not used as seed content.

CREATE TABLE IF NOT EXISTS qke_theme_nodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid REFERENCES qke_theme_nodes(id) ON DELETE RESTRICT,
  slug text NOT NULL UNIQUE,
  node_kind text NOT NULL DEFAULT 'theme'
    CHECK (node_kind IN ('domain','category','theme','concept','other')),
  definition text,
  scope_note text,
  sort_order integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','under_review','published','retired')),
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_qke_theme_nodes_parent_order
  ON qke_theme_nodes(parent_id, sort_order, slug);
CREATE INDEX IF NOT EXISTS idx_qke_theme_nodes_status_kind
  ON qke_theme_nodes(status, node_kind);

CREATE TABLE IF NOT EXISTS qke_theme_labels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  theme_id uuid NOT NULL REFERENCES qke_theme_nodes(id) ON DELETE CASCADE,
  locale text NOT NULL DEFAULT 'ar',
  label text NOT NULL,
  normalized_label text NOT NULL,
  label_type text NOT NULL DEFAULT 'preferred'
    CHECK (label_type IN ('preferred','alternate','transliteration','keyword')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (theme_id, locale, normalized_label, label_type)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_qke_theme_preferred_label
  ON qke_theme_labels(theme_id, locale) WHERE label_type = 'preferred';
CREATE INDEX IF NOT EXISTS idx_qke_theme_labels_lookup
  ON qke_theme_labels(locale, normalized_label);

-- Non-hierarchical semantic relations. Parent-child remains the canonical
-- taxonomy edge in qke_theme_nodes.parent_id.
CREATE TABLE IF NOT EXISTS qke_theme_relations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_theme_id uuid NOT NULL REFERENCES qke_theme_nodes(id) ON DELETE RESTRICT,
  relation_type text NOT NULL
    CHECK (relation_type IN (
      'related_to','overlaps_with','contrasts_with','prerequisite_for',
      'part_of','manifestation_of','cause_of','result_of'
    )),
  object_theme_id uuid NOT NULL REFERENCES qke_theme_nodes(id) ON DELETE RESTRICT,
  evidence_note text NOT NULL,
  claim_id uuid NOT NULL REFERENCES knowledge_claims(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (subject_theme_id <> object_theme_id),
  UNIQUE (subject_theme_id, relation_type, object_theme_id, claim_id)
);

CREATE INDEX IF NOT EXISTS idx_qke_theme_relations_subject
  ON qke_theme_relations(subject_theme_id, relation_type);
CREATE INDEX IF NOT EXISTS idx_qke_theme_relations_object
  ON qke_theme_relations(object_theme_id, relation_type);

-- One assignment represents one theme attached to one verse. A word span is
-- optional: NULL/NULL means verse-level; otherwise both inclusive bounds exist.
CREATE TABLE IF NOT EXISTS qke_theme_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  theme_id uuid NOT NULL REFERENCES qke_theme_nodes(id) ON DELETE RESTRICT,
  verse_id uuid NOT NULL REFERENCES quran_verses(id) ON DELETE RESTRICT,
  span_start_word smallint,
  span_end_word smallint,
  assertion_kind text NOT NULL
    CHECK (assertion_kind IN ('explicit','implicit')),
  evidence_note text NOT NULL,
  annotation_method text NOT NULL DEFAULT 'human'
    CHECK (annotation_method IN ('human','llm_suggested','imported_original')),
  confidence numeric(5,4) CHECK (confidence BETWEEN 0 AND 1),
  claim_id uuid NOT NULL UNIQUE REFERENCES knowledge_claims(id) ON DELETE RESTRICT,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (span_start_word IS NULL AND span_end_word IS NULL)
    OR
    (span_start_word IS NOT NULL AND span_end_word IS NOT NULL
      AND span_start_word > 0 AND span_end_word >= span_start_word)
  )
);

CREATE INDEX IF NOT EXISTS idx_qke_theme_assignments_theme_verse
  ON qke_theme_assignments(theme_id, verse_id);
CREATE INDEX IF NOT EXISTS idx_qke_theme_assignments_verse
  ON qke_theme_assignments(verse_id, theme_id);
CREATE INDEX IF NOT EXISTS idx_qke_theme_assignments_span
  ON qke_theme_assignments(verse_id, span_start_word, span_end_word)
  WHERE span_start_word IS NOT NULL;

-- Append-only editorial history; source citations and review decisions live
-- in claim_sources / claim_reviews and are linked through claim_id.
CREATE TABLE IF NOT EXISTS qke_theme_assignment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES qke_theme_assignments(id) ON DELETE RESTRICT,
  event_type text NOT NULL
    CHECK (event_type IN ('created','submitted','approved','rejected','returned','superseded','commented')),
  actor_ref text,
  note text,
  event_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_qke_theme_assignment_events_assignment
  ON qke_theme_assignment_events(assignment_id, created_at DESC);

CREATE OR REPLACE FUNCTION qke_theme_guard_hierarchy()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'A theme node cannot be its own parent.';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
    IF EXISTS (
      WITH RECURSIVE descendants(id) AS (
        SELECT id FROM qke_theme_nodes WHERE parent_id = NEW.id
        UNION
        SELECT child.id
        FROM qke_theme_nodes child
        JOIN descendants parent_node ON child.parent_id = parent_node.id
      )
      SELECT 1 FROM descendants WHERE id = NEW.parent_id
    ) THEN
      RAISE EXCEPTION 'Theme hierarchy cycle detected.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_qke_theme_hierarchy_guard ON qke_theme_nodes;
CREATE TRIGGER trg_qke_theme_hierarchy_guard
BEFORE INSERT OR UPDATE OF parent_id ON qke_theme_nodes
FOR EACH ROW EXECUTE FUNCTION qke_theme_guard_hierarchy();

CREATE OR REPLACE FUNCTION qke_theme_assignment_events_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Theme assignment events are append-only.';
END;
$$;

DROP TRIGGER IF EXISTS trg_qke_theme_assignment_events_immutable ON qke_theme_assignment_events;
CREATE TRIGGER trg_qke_theme_assignment_events_immutable
BEFORE UPDATE OR DELETE ON qke_theme_assignment_events
FOR EACH ROW EXECUTE FUNCTION qke_theme_assignment_events_immutable();

INSERT INTO qke_permissions(permission_key, description) VALUES
  ('qke.themes.read', 'Read published Quranic theme taxonomy and annotations'),
  ('qke.themes.manage', 'Create and edit draft Quranic themes and annotations'),
  ('qke.themes.review', 'Approve or reject Quranic themes and annotations')
ON CONFLICT (permission_key) DO NOTHING;

INSERT INTO qke_role_permissions(role_id, permission_id)
SELECT r.id, p.id
FROM qke_roles r
CROSS JOIN qke_permissions p
WHERE
  (p.permission_key = 'qke.themes.read' AND r.role_key IN (
    'morphology_reviewer', 'senior_morphology_reviewer', 'qke_administrator'
  ))
  OR (p.permission_key = 'qke.themes.manage' AND r.role_key IN (
    'morphology_reviewer', 'senior_morphology_reviewer', 'qke_administrator'
  ))
  OR (p.permission_key = 'qke.themes.review' AND r.role_key IN (
    'senior_morphology_reviewer', 'qke_administrator'
  ))
ON CONFLICT DO NOTHING;

INSERT INTO qke_schema_migrations(version)
VALUES ('021_original_quranic_themes')
ON CONFLICT DO NOTHING;

COMMIT;
