BEGIN;

ALTER TABLE qke_theme_relations ADD COLUMN IF NOT EXISTS created_by text;

ALTER TABLE qke_theme_assignment_events
  ADD COLUMN IF NOT EXISTS request_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE qke_theme_assignment_events ALTER COLUMN created_at SET DEFAULT clock_timestamp();
ALTER TABLE qke_theme_node_events ALTER COLUMN created_at SET DEFAULT clock_timestamp();


CREATE OR REPLACE FUNCTION qke_theme_assignment_events_immutable()
RETURNS trigger LANGUAGE plpgsql AS $assignment_events_immutable$
BEGIN
  RAISE EXCEPTION 'qke_theme_assignment_events is append-only';
END;
$assignment_events_immutable$;
DROP TRIGGER IF EXISTS trg_qke_theme_assignment_events_immutable ON qke_theme_assignment_events;
CREATE TRIGGER trg_qke_theme_assignment_events_immutable
BEFORE UPDATE OR DELETE ON qke_theme_assignment_events
FOR EACH ROW EXECUTE FUNCTION qke_theme_assignment_events_immutable();

CREATE TABLE IF NOT EXISTS qke_theme_editorial_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type text NOT NULL CHECK (subject_type IN ('label','relation')),
  subject_id uuid NOT NULL,
  theme_id uuid NOT NULL REFERENCES qke_theme_nodes(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('created','updated','deleted','submitted','approved','rejected','superseded')),
  actor_ref text,
  request_id uuid NOT NULL,
  before_state jsonb,
  after_state jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_qke_theme_editorial_events_theme_time
  ON qke_theme_editorial_events(theme_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_qke_theme_editorial_events_subject
  ON qke_theme_editorial_events(subject_type,subject_id,created_at DESC);
CREATE OR REPLACE FUNCTION qke_theme_editorial_events_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'qke_theme_editorial_events is append-only';
END;
$$;
DROP TRIGGER IF EXISTS trg_qke_theme_editorial_events_immutable ON qke_theme_editorial_events;
CREATE TRIGGER trg_qke_theme_editorial_events_immutable
BEFORE UPDATE OR DELETE ON qke_theme_editorial_events
FOR EACH ROW EXECUTE FUNCTION qke_theme_editorial_events_immutable();

CREATE OR REPLACE FUNCTION qke_capture_theme_editorial_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  subject uuid;
  theme uuid;
  before_doc jsonb;
  after_doc jsonb;
  kind text;
  event_kind text;
  request_setting text;
BEGIN
  request_setting := NULLIF(current_setting('qke.request_id',true),'');
  event_kind := NULLIF(current_setting('qke.event_type',true),'');
  IF TG_TABLE_NAME='qke_theme_labels' THEN
    IF TG_OP='DELETE' THEN subject:=OLD.id; theme:=OLD.theme_id; before_doc:=to_jsonb(OLD); kind:='deleted';
    ELSIF TG_OP='INSERT' THEN subject:=NEW.id; theme:=NEW.theme_id; after_doc:=to_jsonb(NEW); kind:='created';
    ELSE subject:=NEW.id; theme:=NEW.theme_id; before_doc:=to_jsonb(OLD); after_doc:=to_jsonb(NEW); kind:='updated';
    END IF;
  ELSE
    IF TG_OP='DELETE' THEN subject:=OLD.id; theme:=OLD.subject_theme_id; before_doc:=to_jsonb(OLD); kind:='deleted';
    ELSIF TG_OP='INSERT' THEN subject:=NEW.id; theme:=NEW.subject_theme_id; after_doc:=to_jsonb(NEW); kind:='created';
    ELSE subject:=NEW.id; theme:=NEW.subject_theme_id; before_doc:=to_jsonb(OLD); after_doc:=to_jsonb(NEW); kind:='updated';
    END IF;
  END IF;
  INSERT INTO qke_theme_editorial_events(subject_type,subject_id,theme_id,event_type,actor_ref,request_id,before_state,after_state)
  VALUES(CASE WHEN TG_TABLE_NAME='qke_theme_labels' THEN 'label' ELSE 'relation' END,
    subject,theme,COALESCE(event_kind,kind),NULLIF(current_setting('qke.actor_ref',true),''),
    COALESCE(request_setting::uuid,gen_random_uuid()),before_doc,after_doc);
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_qke_theme_label_audit ON qke_theme_labels;
CREATE TRIGGER trg_qke_theme_label_audit
AFTER INSERT OR UPDATE OR DELETE ON qke_theme_labels
FOR EACH ROW EXECUTE FUNCTION qke_capture_theme_editorial_event();
DROP TRIGGER IF EXISTS trg_qke_theme_relation_audit ON qke_theme_relations;
CREATE TRIGGER trg_qke_theme_relation_audit
AFTER INSERT OR UPDATE OR DELETE ON qke_theme_relations
FOR EACH ROW EXECUTE FUNCTION qke_capture_theme_editorial_event();

INSERT INTO qke_schema_migrations(version)
VALUES ('024_quranic_theme_editorial_audit')
ON CONFLICT DO NOTHING;
COMMIT;
