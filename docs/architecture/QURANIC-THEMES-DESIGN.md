# Original Quranic Themes — Architecture and API Contract

Status: foundation migration and design contract
Target: PostgreSQL, QKE API, MCP server, and admin web workbench
Scope: original Midad editorial data only

## 1. Design decision

Midad Themes is an original, evidence-first taxonomy and annotation system. It is not a renamed copy of Ayah Theme, QSAC, QUL Topics, or another third-party classification.

The system deliberately separates four concepts:

1. **Theme taxonomy** — a recursively nested classification of meanings.
2. **Verse annotations** — evidence-backed assignments of one or more themes to a verse or a word span within a verse.
3. **Entities** — people, peoples, places, books, creatures, events, and other referents, managed in the existing entity bounded context.
4. **Semantic relations** — typed links between themes, entities, verses, and claims; these do not replace the taxonomy tree.

Existing `topics`, `qke_topics`, `qke_curated_themes`, and immutable QUL source tables remain intact for compatibility and provenance. The new editorial model uses the `qke_theme_*` tables introduced by migration 021. No third-party theme rows are copied.

## 2. Taxonomy model

`qke_theme_nodes` is an adjacency-list tree with no fixed maximum depth. `node_kind` is descriptive rather than a depth constraint:

- `domain`: broad subject area.
- `category`: major branch within a domain.
- `theme`: a coherent Quranic theme.
- `concept`: a narrower concept or subtheme.
- `other`: reserved for future editorial structures.

The parent relationship is the only source of truth for broader/narrower hierarchy. Non-hierarchical relations belong in `qke_theme_relations`.

Every node has a stable UUID and unique slug. Localized preferred labels, alternate names, transliterations, and search keywords live in `qke_theme_labels`. This avoids making Arabic/English labels part of identity and permits additional locales.

A theme may have any number of child nodes. Deleting a parent with children is restricted. Nodes should be retired rather than deleted after they have been used by published annotations.

## 3. Annotation model

A row in `qke_theme_assignments` links one theme to one canonical Quran verse.

- `assertion_kind=explicit`: the verse directly states the theme.
- `assertion_kind=implicit`: the theme is inferred from the verse's meaning and requires a clear rationale.
- `span_start_word` and `span_end_word`: inclusive word positions within the verse. Both are null for a verse-level assignment; both are required for a span-level assignment.
- `evidence_note`: required editorial explanation. It is not a substitute for a source citation.
- `claim_id`: links to `knowledge_claims`; supporting/contradicting/contextual sources use `claim_sources`, and editorial decisions use `claim_reviews`.
- `annotation_method`: distinguishes human work from model suggestions. Model suggestions are never implicitly approved.
- `confidence`: optional calibrated value from 0 to 1. It is not a substitute for review.

A multi-verse passage is represented by one assignment per verse, allowing exact coverage, search, review, and independent correction. A multi-theme verse has multiple assignments. Duplicate assignment prevention is handled by the application using the verse, theme, span, assertion, and claim identity; different evidence claims may legitimately produce separately reviewable records.

## 4. Editorial workflow

The canonical claim workflow is `draft → under_review → approved`. Rejected claims remain preserved. Corrections create a new claim/assignment and supersede the prior record; published history is not destructively overwritten.

Required gates:

- A theme must be published before its assignment can be published.
- A claim must have at least one supporting source reference before approval, unless an explicitly configured first-party editorial policy permits an original analysis without an external citation.
- Implicit annotations require a non-empty rationale and a reviewer decision.
- LLM-suggested assignments always enter as drafts.
- A reviewer cannot approve a theme node or assignment they authored; independent review is mandatory.
- Every assignment workflow transition writes an append-only `qke_theme_assignment_events` event.
- Every theme-node insert/update is captured by a PostgreSQL trigger in append-only `qke_theme_node_events`, including actor, request UUID, and before/after JSON snapshots.
- Source license status is checked before source material can be attached or imported.

The migration provides the storage primitives. API services must enforce these cross-table workflow rules transactionally.

## 5. REST API contract

Base path: `/v1/admin/themes` for editorial operations and `/v1/themes` for public read-only operations.

### Taxonomy

| Method | Path | Purpose |
|---|---|---|
| GET | `/v1/themes/tree` | Published hierarchy, recursive children |
| GET | `/v1/themes/:id` | Theme detail, labels, counts, relations |
| POST | `/v1/admin/themes` | Create a draft node |
| PATCH | `/v1/admin/themes/:id` | Edit draft metadata or move node |
| POST | `/v1/admin/themes/:id/labels` | Add localized labels |
| POST | `/v1/admin/themes/:id/relations` | Add a sourced semantic relation |
| POST | `/v1/admin/themes/:id/submit` | Submit node for review |
| POST | `/v1/admin/themes/:id/approve` | Approve/publish node |
| POST | `/v1/admin/themes/:id/retire` | Retire node without deleting history |
| GET | `/v1/admin/themes/:id/events` | Read append-only lifecycle events with before/after snapshots |

### Verse annotations

| Method | Path | Purpose |
|---|---|---|
| GET | `/v1/themes/:id/verses` | Paginated verses assigned to a theme |
| GET | `/v1/verses/:surah/:ayah/themes` | All published theme assignments for a verse |
| POST | `/v1/admin/theme-assignments` | Create draft assignment |
| PATCH | `/v1/admin/theme-assignments/:id` | Edit a draft/returned assignment |
| POST | `/v1/admin/theme-assignments/:id/submit` | Submit for review |
| POST | `/v1/admin/theme-assignments/:id/approve` | Approve after evidence validation |
| POST | `/v1/admin/theme-assignments/:id/reject` | Reject with mandatory rationale |
| POST | `/v1/admin/theme-assignments/:id/supersede` | Replace while preserving history |

### Request shape

Create assignment:

```json
{
  "themeId": "uuid",
  "surahNumber": 2,
  "ayahNumber": 255,
  "span": { "startWord": 1, "endWord": 4 },
  "assertionKind": "explicit",
  "evidenceNote": "Explain why this span expresses the selected theme.",
  "annotationMethod": "human",
  "confidence": 0.98,
  "claim": {
    "kind": "thematic_annotation",
    "methodology": "editorial_review",
    "sources": [
      {
        "sourceReferenceId": "uuid",
        "supportType": "supports",
        "note": "Relevant locator and reasoning."
      }
    ]
  }
}
```

The example is illustrative only; it does not assert that the selected span is a valid annotation.

Responses use a stable envelope: `{ "data": ..., "meta": { "requestId": "...", "version": "v1" } }`. Lists include cursor pagination and total counts only when inexpensive and accurate. Validation errors use field paths; conflicts return HTTP 409; unauthenticated and unauthorized requests return 401/403.

## 6. MCP tool contract

Expose equivalent bounded tools, not unrestricted SQL:

- `themes_list_tree`
- `themes_get`
- `themes_create_draft`
- `themes_update_draft`
- `themes_add_label`
- `themes_add_relation`
- `themes_submit_for_review`
- `quran_approve_theme`
- `quran_retire_theme`
- `quran_get_theme_events`
- `quran_create_theme_assignment`
- `quran_submit_theme_assignment`
- `quran_approve_theme_assignment`
- `quran_reject_theme_assignment`
- `theme_assignments_list`
- `theme_assignments_create_draft`
- `theme_assignments_submit`
- `theme_assignments_approve`
- `theme_assignments_reject`

Read tools require the relevant read scope. Mutations require the narrowest corresponding write/review scope. Approval is a separate permission from authoring. Taxonomy retirement requires the dedicated `qke.themes.admin` permission and is restricted to `qke_administrator`. REST and MCP now consume the same `@qke/shared/quranic-themes` validation contract for taxonomy and assignment creation. The remaining workflow SQL and transaction orchestration in MCP is not yet routed through a shared domain service; this is a tracked architectural follow-up and must be completed before claiming full parity.

## 7. Authorization matrix

| Capability | Reader | Editor | Reviewer | Administrator |
|---|---:|---:|---:|---:|
| Read published taxonomy and annotations | Yes | Yes | Yes | Yes |
| Create/edit draft taxonomy | No | Yes | Yes | Yes |
| Create/edit draft assignments | No | Yes | Yes | Yes |
| Submit for review | No | Yes | Yes | Yes |
| Approve/reject | No | No* | Yes | Yes |
| Retire taxonomy node | No | No | No | Yes |
| Manage roles and policy | No | No | No | Yes |

`* Reviewer-author separation is enforced by policy; a reviewer may author only where independent second-person review is still guaranteed.

All write operations must be audited with actor identity, request ID, timestamp, and before/after values. Never grant database credentials or generic SQL execution to ordinary MCP clients.

## 8. Query and indexing strategy

- Fetch a tree using a recursive CTE, with a maximum response depth/page size at the API boundary rather than a database taxonomy-depth limit.
- Fetch descendants by `parent_id`; use `qke_theme_nodes(parent_id, sort_order, slug)`.
- Fetch verse assignments through `verse_id` and theme assignments through `theme_id, verse_id`.
- Use `qke_theme_labels.normalized_label` for deterministic normalized search. Add trigram/full-text indexes only after representative query plans are measured.
- Never use display-script Quran text or font glyph mappings as search keys. Resolve spans against canonical word occurrences for the selected text edition.

## 9. Non-goals and safety boundaries

- No Ayah Theme records or restricted source content are imported.
- No external taxonomy is copied as Midad-owned content.
- No AI-generated annotation is automatically published.
- No change is made to canonical Quran text, Uthmani display editions, or immutable source records.
- No existing `qke_curated_themes` rows are deleted or migrated automatically.
- This migration is additive and must be applied through the repository migration runner after review and tests.

## 10. Implementation sequence

1. Apply migrations 021–023 in an isolated development database and test constraints, hierarchy-cycle rejection, and append-only assignment/theme-node event history.
2. Implement a shared domain service in the existing topics/evidence bounded contexts.
3. Add REST controllers and DTO validation in `apps/api`.
4. Add scoped MCP tools that call the same service.
5. Add admin UI for taxonomy tree editing, verse-span annotation, source citation, and review queue.
6. Add public read-only theme explorer after a reviewed seed taxonomy exists.
7. Add curated original content gradually; no bulk model-generated publication.

## 11. Acceptance criteria

- A taxonomy can be nested to arbitrary practical depth.
- Cycles and self-parenting are rejected by the database.
- A verse can carry multiple themes and a theme can cover multiple verses.
- An assignment can identify an inclusive word span or the whole verse.
- Explicit and implicit assertions are distinct.
- Every assignment links to a knowledge claim and can carry source references/reviews.
- LLM suggestions remain drafts.
- Review history is append-only.
- Existing Quran text and QUL source rows remain unchanged.
- Migration can be applied once, is safe to rerun under the migration runner, and does not require production data mutation beyond additive DDL.
