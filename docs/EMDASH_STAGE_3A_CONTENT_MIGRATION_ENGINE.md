# EmDash Stage 3A — Content Migration Engine

Status: **local dry-run engine implemented (no remote writes)**. Date: 2026-12-20.

## Purpose

Deterministic, idempotent pipeline that scans Astro Markdown/MDX content, validates frontmatter, converts body content to Portable Text, and emits reviewable manifests/reports. No Cloudflare resources, no remote EmDash API/DB writes, no media uploads.

## Actual inventory (dry-run, this repo)

- Discovered: **89** documents (`src/content/blog` + `src/content/authors`)
- Blog: 66 (en 22, es 22, ja 22) — `.mdx` 63, `.md` 3
- Authors: 23 (`.md`)
- Missing author references: 0
- Duplicate identifiers: 0
- Translation candidates: 22 (all locales present, none auto-verified)
- Media references: 89
- Warnings include preserved unknown frontmatter (`translationKey`) and preserved non-empty author bodies.
- Valid: 83, Invalid: 6, Converted: 83, Blocked: 6
- Validation errors: 0, Conversion/unsupported errors: 9, Warnings: 2
- Blocking conversion diagnostics are reported explicitly (no silent drop). Fenced code blocks are preserved as source but marked `unverified-pt-code-block` until EmDash target schema is verified; this makes affected docs blocked/manual-mapping (6 docs / 9 fenced-code diagnostics).

## Architecture

```text
scripts/emdash-migrate-dry-run.ts (CLI)
  -> src/migration/run.ts (orchestrator)
     -> discover.ts      (recursive scan, hashes, locale/slug)
     -> frontmatter.ts   (YAML parse via `yaml`)
     -> normalize.ts     (post/author normalization + validation)
     -> portable-text.ts (AST parse via unified/remark, PT conversion)
     -> analyze.ts       (manifest, media, translation candidates, report)
     -> utils.ts         (sha256, stable stringify, walk)
```

## CLI

```sh
npm run emdash:migrate:dry-run -- --root . --out .emdash/migration-dry-run
```

Outputs (deterministic):

- `migration-manifest.json`
- `migration-report.json` / `migration-report.md`
- `migration-diagnostics.json`
- `migration-media.json`
- `migration-translation-candidates.json`

Exit code: non-zero when invalid/blocked documents exist.

## Supported conversions (verified Portable Text blocks)

- Frontmatter YAML (proper parser), required-field validation.
- Markdown/MDX AST parse (`remark-parse`, `remark-gfm`, `remark-frontmatter`, `remark-mdx`).
- Paragraphs, headings, blockquotes, ordered/unordered lists (nested), links, bold/italic, inline code.
- Unicode/Japanese preserved.
- Unknown frontmatter fields preserved and warned.

## Preserved but unverified intermediate content (NOT import-ready Portable Text)

- Fenced code blocks -> `intermediate.codeBlock` (source + language preserved, `verifiedEmDashSchema:false`).
- Standalone images -> `intermediate.imageReference` (URL/path + alt preserved, `verifiedEmDashSchema:false`).
- AST parse-failure body -> `intermediate.rawBody` (original source preserved, `verifiedEmDashSchema:false`).
- Blocking behavior: each emits explicit error diagnostic and marks document `blocked` (non-zero dry-run exit). No silent drop. Verify target EmDash schemas before import/mapping.

## Unsupported / blocked (diagnostic, no silent drop)

- MDX import/export, JSX elements/expressions.
- Raw HTML.
- Tables, GFM task-list checkbox state, footnotes, math, reference-style definitions/links/images.
- Inline images inside text blocks.
- Diagnostic fields: source file, locale, slug, construct, location, severity, reason, remediation. Severity `error` => blocked.

## Manifest / IDs / idempotency

- `sourceId`: `post:<locale>:<slug>` or `author:<slug>`.
- Entry includes source hash, normalized payload hash, validation/conversion status, diagnostics, migration status placeholder.
- Manifest/report use stable JSON key ordering and deterministic ordering.
- Repeated unchanged runs produce identical manifests.

## Incremental future design (Stage 3B, not implemented)

- Use `sourceId` + `sourceHash`/payload hash to detect unchanged/changed/new records.
- Chunked, resumable remote writes (Workers CPU limits) with per-item status.
- No implicit overwrite; explicit upsert policy per sourceId.

## Known limitations

- No remote EmDash writes, no R2 upload performed by this engine.
- Translation groups are candidates only (human verification required). Collisions are detected/blocked; no silent overwrite.
- Code-block/image EmDash PT target schemas unverified; preserved as intermediate nodes and blocked until schema verification + mapping.
- Table/MDX/HTML/footnote/math/reference-style content blocked until explicit mapping exists.
- Author refs validated by name/slug match; no CMS user merge.
- `translationKey` and other unmapped frontmatter preserved as unknown (not discarded). Author bodies preserved; non-empty bodies warned for mapping review.
