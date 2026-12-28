# Quranic Knowledge Engine (Midad — QKE)

An evidence-first, multilingual Quranic knowledge engine for searching, studying, connecting, and reviewing Quranic text, divisions, topics, similar verses, mutashabihat phrases, pattern collections, and MCP agent integrations.

## Key Capabilities

1. **Unified QUL Knowledge Base & Search Engine**
   - Ingests approved Quranic Universal Library (QUL) editions (`uthmani`, `uthmani-simple`, `digital-khatt-v2`), metadata/divisions (`juz`, `hizb`, `manzil`, `rub`, `ruku`, `sajda`), topics (`2,512`), similar ayahs (`3,552` pairs), and mutashabihat phrases (`814` groups + `2,232` verse links).
   - Preserves license gates: `morphology/*` (`review_required`) and `ayah-theme` (`permission_required`) are catalogued with SHA-256 checksums without unauthorized ingestion.
   - KFGQPC Hafs Smart v8 Mushaf display layer (`resources/hafs_smart_v8.xml` + unmodified `/fonts/hafssmart.8.woff2`) seeded idempotently before startup via `npm run data:seed:hafs`.
2. **Public Bilingual Explorers (`ar` RTL / `en` LTR)**
   - Quran Reader with Verses, Continuous, and Mushaf views (`/quran`).
   - Exact & normalized verse/word search (`/search`).
   - Quranic Topics (`/topics`), Mutashabihat & Similar Ayahs (`/mutashabihat`), Divisions & Sajdahs (`/divisions`), and Pattern Collections (`/collections`).
3. **Admin Governance & Full CRUD Workbenches**
   - QUL Datasets & Knowledge CRUD Workbench (`/admin/datasets`) with full create/edit/delete for topics, similar ayahs, mutashabihat phrases, divisions, and editorial themes.
   - Pattern Collections (`/admin/collections`), Database Management (`/admin/database`), Morphology Licenses (`/admin/morphology/licenses`), MCP & OAuth 2.1 (`/admin/mcp`), and Users & Roles (`/admin/users`).

## Local Setup & Data Commands

Requirements: Node.js 22+ and npm 10.9.4 (the repository-pinned package manager).

```bash
npm ci
npm run data:seed:hafs     # KFGQPC Hafs Smart v8 display layer (runs automatically on predev/prestart)
npm run data:merge:qul     # Merge approved QUL datasets from resources/qul-bundle.zip into Midad DB
npm run dev                # Start Next.js web app on http://localhost:3000
```

## Database Configuration

SQLite is the default database for development and production. Set `DATABASE_DRIVER=sqlite` and `SQLITE_PATH` to the persistent database file. A `DATABASE_URL` value does not switch the database engine. PostgreSQL is opt-in: set `DATABASE_DRIVER=postgres` and provide `DATABASE_URL`. For Coolify, `docker-compose.coolify.yml` uses one shared persistent SQLite volume for the web, API, and MCP services; operators choosing PostgreSQL can use `docker-compose.coolify.postgres.yml`. Switching an existing production deployment between engines requires a separately planned backup and data migration; changing the Compose file alone does not migrate existing data.

## Verification

```bash
node --test tests/hafs-smart-resources.test.mjs tests/qul-bundle.test.mjs tests/qul-knowledge-crud.test.mjs tests/mcp-server.test.mjs tests/database-management.test.mjs
npm run lint
npm run build
```

## Documentation

- `docs/database/QUL-DATASETS.md`
- `docs/database/THIRD-PARTY-NOTICES.md`
- `docs/research/DATA-IMPORT.md`
- `docs/architecture/ARCHITECTURE.md`
- `docs/database/DATABASE-DESIGN.md`
- `docs/design-system/UI-UX-PRO-MAX.md`
