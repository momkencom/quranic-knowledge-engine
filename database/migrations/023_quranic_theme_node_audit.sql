BEGIN;
CREATE TABLE IF NOT EXISTS qke_theme_node_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 theme_id uuid NOT NULL REFERENCES qke_theme_nodes(id) ON DELETE RESTRICT,
 event_type text NOT NULL CHECK (event_type IN ('created','updated','status_changed')),
 actor_ref text,
 request_id uuid NOT NULL,
 before_state jsonb,
 after_state jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_qke_theme_node_events_theme_time ON qke_theme_node_events(theme_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_qke_theme_node_events_request ON qke_theme_node_events(request_id);
CREATE OR REPLACE FUNCTION qke_theme_node_events_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'qke_theme_node_events is append-only'; END; $$;
DROP TRIGGER IF EXISTS trg_qke_theme_node_events_immutable ON qke_theme_node_events;
CREATE TRIGGER trg_qke_theme_node_events_immutable BEFORE UPDATE OR DELETE ON qke_theme_node_events FOR EACH ROW EXECUTE FUNCTION qke_theme_node_events_immutable();
CREATE OR REPLACE FUNCTION qke_capture_theme_node_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE request_setting text;
BEGIN
 request_setting := NULLIF(current_setting('qke.request_id',true),'');
 IF TG_OP='INSERT' THEN
  INSERT INTO qke_theme_node_events(theme_id,event_type,actor_ref,request_id,before_state,after_state)
  VALUES(NEW.id,'created',COALESCE(NEW.updated_by,NEW.created_by),COALESCE(request_setting::uuid,gen_random_uuid()),NULL,to_jsonb(NEW));
  RETURN NEW;
 END IF;
 INSERT INTO qke_theme_node_events(theme_id,event_type,actor_ref,request_id,before_state,after_state)
 VALUES(NEW.id,CASE WHEN OLD.status IS DISTINCT FROM NEW.status THEN 'status_changed' ELSE 'updated' END,
 COALESCE(NEW.updated_by,NEW.created_by,OLD.updated_by,OLD.created_by),COALESCE(request_setting::uuid,gen_random_uuid()),to_jsonb(OLD),to_jsonb(NEW));
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_qke_capture_theme_node_event ON qke_theme_nodes;
CREATE TRIGGER trg_qke_capture_theme_node_event AFTER INSERT OR UPDATE ON qke_theme_nodes FOR EACH ROW EXECUTE FUNCTION qke_capture_theme_node_event();
COMMIT;
