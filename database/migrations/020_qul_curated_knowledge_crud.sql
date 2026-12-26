BEGIN;

CREATE TABLE IF NOT EXISTS qke_topics (
  id text PRIMARY KEY,
  topic_id integer UNIQUE,
  name_en text NOT NULL,
  name_ar text,
  parent_id integer,
  thematic_parent_id integer,
  ontology_parent_id integer,
  description_clean text,
  wiki_link text,
  is_thematic boolean NOT NULL DEFAULT false,
  is_ontology boolean NOT NULL DEFAULT false,
  ayahs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  related_topics_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_dataset_key text,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_qke_topics_status ON qke_topics(status, name_en);
CREATE INDEX IF NOT EXISTS idx_qke_topics_parent ON qke_topics(parent_id);

CREATE TABLE IF NOT EXISTS qke_similar_ayahs (
  id text PRIMARY KEY,
  verse_key text NOT NULL,
  surah_number smallint NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
  ayah_number smallint NOT NULL CHECK (ayah_number >= 1),
  matched_ayah_key text NOT NULL,
  matched_surah_number smallint NOT NULL CHECK (matched_surah_number BETWEEN 1 AND 114),
  matched_ayah_number smallint NOT NULL CHECK (matched_ayah_number >= 1),
  matched_words_count integer NOT NULL DEFAULT 0 CHECK (matched_words_count >= 0),
  coverage integer NOT NULL DEFAULT 0 CHECK (coverage BETWEEN 0 AND 100),
  score integer NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  match_words_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_dataset_key text,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (verse_key, matched_ayah_key)
);

CREATE INDEX IF NOT EXISTS idx_qke_similar_ayahs_verse ON qke_similar_ayahs(surah_number, ayah_number, score DESC);

CREATE TABLE IF NOT EXISTS qke_mutashabihat_phrases (
  id text PRIMARY KEY,
  phrase_key text NOT NULL UNIQUE,
  source_verse_key text NOT NULL,
  word_from integer NOT NULL DEFAULT 1,
  word_to integer NOT NULL DEFAULT 1,
  surahs_count integer NOT NULL DEFAULT 1,
  ayahs_count integer NOT NULL DEFAULT 1,
  occurrences_count integer NOT NULL DEFAULT 1,
  ayah_ranges_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  label_ar text,
  notes text,
  source_dataset_key text,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_qke_mutashabihat_source ON qke_mutashabihat_phrases(source_verse_key, occurrences_count DESC);

CREATE TABLE IF NOT EXISTS qke_quran_divisions (
  id text PRIMARY KEY,
  division_type text NOT NULL CHECK (division_type IN ('juz','hizb','manzil','rub','ruku','sajda')),
  division_number integer NOT NULL CHECK (division_number >= 1),
  surah_ruku_number integer,
  sajdah_type text CHECK (sajdah_type IS NULL OR sajdah_type IN ('optional','required')),
  verses_count integer NOT NULL DEFAULT 0,
  first_verse_key text NOT NULL,
  last_verse_key text NOT NULL,
  verse_mapping_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text,
  source_dataset_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (division_type, division_number)
);

CREATE INDEX IF NOT EXISTS idx_qke_quran_divisions_type ON qke_quran_divisions(division_type, division_number);

CREATE TABLE IF NOT EXISTS qke_curated_themes (
  id text PRIMARY KEY,
  theme_text text NOT NULL,
  surah_number smallint NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
  ayah_from smallint NOT NULL CHECK (ayah_from >= 1),
  ayah_to smallint NOT NULL CHECK (ayah_to >= ayah_from),
  keywords text NOT NULL DEFAULT '',
  total_ayahs integer NOT NULL DEFAULT 1,
  notes text,
  source_dataset_key text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_qke_curated_themes_surah ON qke_curated_themes(surah_number, ayah_from);

INSERT INTO qke_schema_migrations(version)
VALUES ('020_qul_curated_knowledge_crud')
ON CONFLICT DO NOTHING;

COMMIT;
