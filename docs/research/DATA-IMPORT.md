# Quran dataset resources & pre-boot seeding

## Committed `resources/` inventory (verified)

Only the **KFGQPC Hafs Smart v8** display-layer assets are committed in the current working tree (4.9 MB total):

| File | Bytes | SHA-256 | Integrity Notes |
|---|---:|---|---|
| `resources/hafs_smart_v8.xml` | 4,685,098 | `3dca824c0db1a1782f7e28d3c1239e7307690781a300dc14c698195af68c501c` | UTF-8 XML, 6,236 `<ROW>`, 114 surahs, 604 pages, 30 juz, 0 duplicates, 0 empty fields |
| `resources/hafssmart.8.woff2` | 90,512 | `9c8e031ed7d97b144e97469fb02d1a7bebf72c1870414b133d276db2be6761b5` | Unmodified WOFF2 (`wOF2`, 12 tables); copied verbatim to `apps/web/public/fonts/hafssmart.8.woff2` |
| `resources/hafssmart.8.ttf` | 301,184 | `18c5641d1a9433499660122eccc6388bf89b9c8b752e5957aff41a2bed2c976b` | Digitally signed (`DSIG`, 13 tables) provenance archive, unmodified |

> **Absent legacy/external archives**: `resources/uthmani.json`, `resources/uthmani-words/`, `resources/surah-metadata.json`, `resources/uthmani-manifest.json`, and `resources/qul-bundle.zip` are **not** present in the current working tree. Supply `resources/qul-bundle.zip` externally before running `npm run data:seed:qul`.

## Hafs Smart v8 pre-boot seeding

`scripts/seed-hafs-smart.mjs` runs automatically before the app starts:

- Local npm lifecycle: `predev` and `prestart` in both root `package.json` and `apps/web/package.json`.
- Docker container entrypoint (`docker/entrypoint.sh`): runs when `SEED_HAFS_SMART_ON_BOOT=true` (default enabled), while `seed-qul.mjs` only runs if `SEED_QUL_ON_BOOT=true` **and** `resources/qul-bundle.zip` exists.
- Manual command:

```sh
npm run data:seed:hafs
```

The seeder supports both **PostgreSQL** (`pg`, schema in `database/migrations/019_hafs_smart_display_layer.sql`) and **SQLite** (`node:sqlite`, default `data/qke-dev.sqlite`):

1. Verifies exact SHA-256 checksums for all three committed files under `resources/`.
2. Parses all 6,236 `<ROW>` records without altering `aya_text` or `aya_text_emlaey`.
3. Validates 114 surahs, 604 pages, 30 juz, unique `(surah_number, ayah_number)`, unique `row_id`, non-empty fields, and `1 <= line_start <= line_end <= 15`.
4. Inserts atomically into `qke_mushaf_display_verses` and `qke_mushaf_display_manifest`.
5. Skips instantaneously on subsequent boots when manifest checksums and verse count match; fails explicitly if checksum drift is detected.

## Immutability & glyph isolation

- PostgreSQL triggers reject `UPDATE`, `DELETE`, and `TRUNCATE` on both `qke_mushaf_display_manifest` and `qke_mushaf_display_verses`.
- Every `aya_text` contains **Private Use Area (`U+E000–U+F8FF`)** glyph codes and **RLM (`U+200F`)** tied exclusively to `KFGQPC Hafs Smart`.
- Display glyphs are **never** indexed for search or morphology and are **never** copied verbatim by the reader's copy button (which copies canonical Uthmani text or clean `aya_text_emlaey`).
- License terms and verbatim KFGQPC EULA are documented in `docs/database/THIRD-PARTY-NOTICES.md`.

