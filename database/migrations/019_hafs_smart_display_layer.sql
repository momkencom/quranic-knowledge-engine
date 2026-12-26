BEGIN;

CREATE TABLE IF NOT EXISTS qke_mushaf_display_manifest (
  dataset_key text PRIMARY KEY,
  source_filename text NOT NULL,
  source_sha256 char(64) NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  woff2_sha256 char(64) NOT NULL CHECK (woff2_sha256 ~ '^[0-9a-f]{64}$'),
  ttf_sha256 char(64) NOT NULL CHECK (ttf_sha256 ~ '^[0-9a-f]{64}$'),
  verse_count integer NOT NULL CHECK (verse_count = 6236),
  surah_count integer NOT NULL CHECK (surah_count = 114),
  page_count integer NOT NULL CHECK (page_count = 604),
  juz_count integer NOT NULL CHECK (juz_count = 30),
  license_label text NOT NULL,
  license_status text NOT NULL DEFAULT 'approved_non_commercial_unmodified'
    CHECK (license_status IN ('pending_review','approved_non_commercial_unmodified','restricted','rejected')),
  seeded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS qke_mushaf_display_verses (
  surah_number smallint NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
  ayah_number smallint NOT NULL CHECK (ayah_number >= 1),
  row_id integer NOT NULL UNIQUE CHECK (row_id BETWEEN 1 AND 6236),
  jozz smallint NOT NULL CHECK (jozz BETWEEN 1 AND 30),
  page smallint NOT NULL CHECK (page BETWEEN 1 AND 604),
  line_start smallint NOT NULL CHECK (line_start BETWEEN 1 AND 15),
  line_end smallint NOT NULL CHECK (line_end BETWEEN line_start AND 15),
  sura_name_ar text NOT NULL CHECK (length(btrim(sura_name_ar)) > 0),
  sura_name_en text NOT NULL CHECK (length(btrim(sura_name_en)) > 0),
  aya_text text NOT NULL CHECK (length(aya_text) > 0),
  aya_text_emlaey text NOT NULL CHECK (length(aya_text_emlaey) > 0),
  source_sha256 char(64) NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (surah_number, ayah_number)
);

CREATE INDEX IF NOT EXISTS idx_qke_mushaf_display_page
  ON qke_mushaf_display_verses(page, line_start, surah_number, ayah_number);

CREATE INDEX IF NOT EXISTS idx_qke_mushaf_display_jozz
  ON qke_mushaf_display_verses(jozz, surah_number, ayah_number);

CREATE OR REPLACE FUNCTION qke_reject_immutable_mushaf_display_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'KFGQPC Hafs Smart display records are immutable; publish a new dataset version instead.'
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS qke_immutable_mushaf_display_manifest ON qke_mushaf_display_manifest;
CREATE TRIGGER qke_immutable_mushaf_display_manifest
  BEFORE UPDATE OR DELETE ON qke_mushaf_display_manifest
  FOR EACH ROW EXECUTE FUNCTION qke_reject_immutable_mushaf_display_mutation();

DROP TRIGGER IF EXISTS qke_immutable_mushaf_display_manifest_truncate ON qke_mushaf_display_manifest;
CREATE TRIGGER qke_immutable_mushaf_display_manifest_truncate
  BEFORE TRUNCATE ON qke_mushaf_display_manifest
  FOR EACH STATEMENT EXECUTE FUNCTION qke_reject_immutable_mushaf_display_mutation();

DROP TRIGGER IF EXISTS qke_immutable_mushaf_display_verses ON qke_mushaf_display_verses;
CREATE TRIGGER qke_immutable_mushaf_display_verses
  BEFORE UPDATE OR DELETE ON qke_mushaf_display_verses
  FOR EACH ROW EXECUTE FUNCTION qke_reject_immutable_mushaf_display_mutation();

DROP TRIGGER IF EXISTS qke_immutable_mushaf_display_verses_truncate ON qke_mushaf_display_verses;
CREATE TRIGGER qke_immutable_mushaf_display_verses_truncate
  BEFORE TRUNCATE ON qke_mushaf_display_verses
  FOR EACH STATEMENT EXECUTE FUNCTION qke_reject_immutable_mushaf_display_mutation();

INSERT INTO qke_schema_migrations(version)
VALUES ('019_hafs_smart_display_layer')
ON CONFLICT DO NOTHING;

COMMIT;
