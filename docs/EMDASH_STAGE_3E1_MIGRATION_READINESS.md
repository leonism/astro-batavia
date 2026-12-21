# EmDash Stage 3E-1 Migration Readiness + Exception Registry

## Purpose

- Offline/read-only readiness gate over consolidated Stage 3A-3D outputs.
- Classifies every source record as `ready | blocked | requires-editorial-review | excluded`.
- Emits deterministic exception registry for every unresolved diagnostic/blocker.
- No remote EmDash/D1/R2 writes. No source MD/MDX edits. No translation auto-approval/IDs.

## Inputs (reused)

- `migration-report.json` / manifest (Stage 3A)
- `import-plan.json` + `import-report.json` + mapping/byline artifacts (Stage 3B/3C)
- `media-inventory-report.json` (Stage 3D-1)
- `taxonomy-resolution-report.json` (Stage 3D-3)
- `translation-resolution-report.json` / `translation-editorial-review.json` (Stage 3D-4)

## Readiness model

- `ready`: no unresolved diagnostics/exceptions and no missing mandatory destination requirement.
- `blocked`: error-severity diagnostic, contradictory identity/evidence, or unresolved mandatory mapping making safe import impossible.
- `requires-editorial-review`: no blocking contradiction, but unresolved warnings require human/technical confirmation (media retrieval/licensing/ID mapping, translation approval, route/date semantics, unmapped fields).
- `excluded`: record excluded/unsupported by Stage 3A/import plan.

Warnings are not auto-promoted to ready. No automatic diagnostic resolution is performed (`unresolvedDiagnosticsBefore == unresolvedDiagnosticsAfter`).

## Severity / rule highlights

- `error` / contradictory identity (e.g. conflicting byline authorRef): `blocked` for standalone content readiness of that record.
- Translation conflicting: `translationRelationshipReadiness=blocked` (candidate-level/group scope) and review-gated; does **not** auto-block standalone post content import.
- Translation partial/strong-unapproved: `requires-editorial-review` for translation relationship; no `translationOf`/group IDs.
- External media unresolved (no verified EmDash media ID, availability/licensing unverified): `requires-editorial-review`.
- Unknown/unmapped frontmatter, route/date semantic confirmations: `requires-editorial-review`.
- Orphaned `astro-batavia-team.md` author profile: explicit editorial exception attached to the author record (no auto-delete/map).

## Exception schema (machine-readable)

`migration-exceptions.json`:

- `exceptionId` (stable hash), `scope` (`record` | `translation-candidate`)
- Record-scope: `sourceId`, `sourcePath`, `contentType`, `locale`, `slug`
- Group-scope (translation candidate): `candidateId`, `affectedRecords[]` (`sourceId`, `sourcePath`, `contentType`, `locale`, `slug`), plus neutral group `sourcePath`/`slug`
- `category`, `severity`, `construct`
- `originalDiagnostic` (preserved), `explanation`, `requiredAction`
- `resolutionKind` (`automatic|editorial|technical|editorial-or-technical`)
- `status` (`open`), `blocksReadiness`, `blocksContentReadiness`, `blocksTranslationRelationship`, `requiresEditorialReview`, `editorialApprovalStatus`
- `dependencies`, `evidenceRefs`

Record readiness (`migration-readiness.json` / report records) includes:

- `contentReadiness` (standalone content), `translationRelationshipReadiness` (`not-applicable|ready|blocked|requires-editorial-review`), `editorialApprovalStatus`
- record exception IDs (`blockingExceptionIds`, `editorialExceptionIds`, `warningExceptionIds`) and `relatedGroupExceptionIds`

## Artifacts

- `migration-readiness.json` (per-record)
- `migration-readiness-report.json` (aggregate)
- `migration-readiness-report.md`
- `migration-exceptions.json`
- `migration-exceptions-report.md`

## Current real-repo result (deterministic dry-run)

- Records assessed: 89
- Readiness: ready 0, blocked 3, requires-editorial-review 86, excluded 0
- Exceptions: 716 (0 automatic / 716 manual)
- Unresolved diagnostics before/after: 693 / 693 (preserved)
- Blocked records: 3 `future-of-artificial-intelligence` locale variants (conflicting byline authorRef identity evidence)
- Explicit review items include: 1 conflicting + 3 partial + 18 strong-unapproved translation candidates (no IDs), orphaned `astro-batavia-team.md`, external media references lacking verified availability/licensing/EmDash media IDs.

## Dependencies / recommended order

1. Resolve blocked byline identity conflicts editorially.
2. Resolve translation conflict/partial/approval decisions; keep pending until real destination IDs exist.
3. Verify media availability/licensing; controlled retrieval/upload; map real EmDash media IDs.
4. Confirm slug/route and date semantics against real EmDash behavior.
5. Review unknown/unmapped frontmatter; map or explicitly accept omission.
6. Re-run readiness gate; only mark ready with evidence.

## Limitations

- Offline only; no destination existence checks against real EmDash.
- No media uploads/fetches; external URLs remain unverified.
- No translation IDs assigned; no editorial decisions invented.
- Existing unresolved Stage 3A-3D diagnostics remain open by design.

## Validation evidence (fill at PR time)

- `npm ci`
- `npx tsc --noEmit`
- `npx vitest run src/migration/`
- `npm run emdash:migrate:dry-run` (x2, byte-identical)
- `npm run emdash:import-plan:dry-run -- --root . --out .emdash/import-plan-stage3e1` (x2, byte-identical)
- `git diff --check`
- prettier on changed files
- build (if practical) / unrelated failures noted separately
