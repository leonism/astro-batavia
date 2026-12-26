# Documentation

## Current implementation (as-is)

This project is built with [Astro](https://astro.build) and currently uses static output (`output: 'static'`) with file-based Markdown/MDX content collections.

## EmDash migration (proposed, not implemented)

Stage 0 audit/planning docs (no application changes):

- [`EMDASH_MIGRATION.md`](./EMDASH_MIGRATION.md) — scope, phases, risks, rollback, external verification.
- [`EMDASH_ARCHITECTURE.md`](./EMDASH_ARCHITECTURE.md) — current vs target architecture, Cloudflare Workers topology, SSR compatibility.
- [`EMDASH_CONTENT_MODEL.md`](./EMDASH_CONTENT_MODEL.md) — posts/authors/pages models, blocks, PT, locales, taxonomies/menus/settings.
- [`EMDASH_MIGRATION_MAPPING.md`](./EMDASH_MIGRATION_MAPPING.md) — source inventory/counts, field/route/media/SEO mapping, PT compatibility.
- [`EMDASH_ACCEPTANCE_CRITERIA.md`](./EMDASH_ACCEPTANCE_CRITERIA.md) — measurable gates per phase.

Stage 3A content migration engine (local dry-run, no remote writes):

- [`EMDASH_STAGE_3A_CONTENT_MIGRATION_ENGINE.md`](./EMDASH_STAGE_3A_CONTENT_MIGRATION_ENGINE.md) — deterministic migration/manifest/report pipeline.

Stage 3B offline import adapter (dry-run, no remote writes/uploads):

- [`EMDASH_STAGE_3B_IMPORT_ADAPTER.md`](./EMDASH_STAGE_3B_IMPORT_ADAPTER.md) — EmDash contract evidence, payload mapping, import-plan/report, idempotency boundaries.
- Dry-run: `npm run emdash:import-plan:dry-run -- --root . --out .emdash/import-plan-dry-run` (outputs `import-plan.json`, `import-report.json`, `import-report.md`)

Stage 3C schema/mapping resolution (offline, no remote writes/uploads):

- [`EMDASH_STAGE_3C_SCHEMA_MAPPING.md`](./EMDASH_STAGE_3C_SCHEMA_MAPPING.md) — verified schema evidence, mapping table, diagnostic classification, media/author/taxonomy/locale rules.
- Dry-run also emits `mapping-report.json` and `mapping-report.md` in the import-plan output dir.

Stage 3D-1 Portable Text code-block compatibility (offline, no remote writes/uploads):

- [`EMDASH_STAGE_3D1_PORTABLE_TEXT.md`](./EMDASH_STAGE_3D1_PORTABLE_TEXT.md) — verified EmDash 1.8.0 code-block PT schema evidence, conversion rules, tests, before/after counts.

Stage 3D-2 byline / author identity resolution (offline, no remote writes/uploads):

- [`EMDASH_STAGE_3D2_BYLINE_RESOLUTION.md`](./EMDASH_STAGE_3D2_BYLINE_RESOLUTION.md) — source identity model, EmDash 1.8.0 byline schema evidence, matching hierarchy, locale/collision/conflict handling, mapping rules, tests, before/after diagnostics.
- Dry-run also emits `byline-mapping.json`, `byline-resolution-report.json`, and `byline-resolution-report.md` in the import-plan output dir.

Stage 3D-3 media inventory / duplicate analysis / R2 upload manifest (offline, no fetches/uploads):

- [`EMDASH_STAGE_3D3_MEDIA_INVENTORY.md`](./EMDASH_STAGE_3D3_MEDIA_INVENTORY.md) — source media model, classification, local/symlink/traversal safety, external URL rules, duplicate evidence, SHA-256, deterministic R2 keys, EmDash media compatibility, before/after diagnostics.

- [`EMDASH_STAGE_3D4_TAXONOMY_TRANSLATION.md`](./EMDASH_STAGE_3D4_TAXONOMY_TRANSLATION.md) — taxonomy inventory/mapping, slug/collision rules, EmDash 1.8.0 term/translation schema evidence, translation candidate evidence model, editorial review gate, diagnostics before/after.
- Dry-runs also emit `media-inventory.json`, `media-inventory-report.json`, `media-inventory-report.md`, `media-upload-manifest.json`, and `media-duplicate-groups.json` in the output dir.

Stage 3E-1 migration readiness / exception registry (offline, no remote writes):

- [`EMDASH_STAGE_3E1_MIGRATION_READINESS.md`](./EMDASH_STAGE_3E1_MIGRATION_READINESS.md) — readiness model, severity rules, exception schema/IDs, dependency order, validation evidence.
- Dry-runs also emit `migration-readiness.json`, `migration-readiness-report.json`, `migration-readiness-report.md`, `migration-exceptions.json`, and `migration-exceptions-report.md` in the output dir.

Stage 3E-2 byline adjudication workflow (offline, no remote writes):

- [`EMDASH_STAGE_3E2_BYLINE_ADJUDICATION.md`](./EMDASH_STAGE_3E2_BYLINE_ADJUDICATION.md) — pending-by-default adjudication schema/workflow for byline identity conflicts.
- Dry-runs load `src/migration/adjudication/byline-adjudication.json` (or `--byline-adjudication`) and emit adjudication report artifacts when present.

## Directory Structure

- **`src/services/`**: Core business logic/data access (e.g., `BlogService.ts`, `SEOService.ts`, `SchemaService.ts`).
- **`src/features/`**: Self-contained functional modules (e.g., `search/`, `blog/`).
- **`src/components/`**: Presentation components (`blog/`, `seo/`, `ui/`, `navigation/`).
- **`src/pages/`**: Routing layer (controllers/orchestration).
- **`src/layouts/`**: Base templates.
- **`src/types/`**: Shared TypeScript definitions.
- **`src/utils/`**: Helpers/plugins.

## Key Principles

1.  **Separation of Concerns**: Logic in `services/`/`features/`, presentation in `components/`.
2.  **Logic-First Components**: Keep `.astro` templates focused.
3.  **Type Safety**: Strict TypeScript.
4.  **Performance by Default**: Prefer build-time work where possible (current static model).

## Example: Enhanced Search Feature

1.  **Engine**: `EnhancedSearchEngine.ts`.
2.  **Client**: `EnhancedSearchClient.ts`.
3.  **UI**: `EnhancedSearchUI.ts`.
4.  **Components**: `src/components/search/`.

## Developer Guide (current)

- **Adding a new content-driven feature (current model)**:
  1.  Define/update schema in `src/content.config.ts` (note: not `src/content/config.ts`).
  2.  Add/update service logic in `src/services/`.
  3.  Add feature module in `src/features/` when interactive/complex.
  4.  Build components in `src/components/`.
  5.  Assemble in `src/pages/`.

- **Maintenance**:
  - Keep domain logic out of layouts/pages.
  - Update types when schemas change.
  - Support light/dark modes for new UI.
