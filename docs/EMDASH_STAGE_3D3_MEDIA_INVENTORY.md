# EmDash Stage 3D-3 — Offline Media Inventory, Duplicate Analysis, and R2 Upload Manifest

Date: 2026-12-21
Branch: `codex/emdash-stage-3d3-media-inventory`
Base: `origin/dev` (`a5bc4f8`)

## Scope

Offline only. No downloads/fetches, no R2 uploads or bucket writes, no D1/EmDash writes or imports, no provisioning/deploy, no secrets/env changes, no DNS/production changes, no media deletion or source edits, no fabricated media IDs, no source URL replacement, and no automatic image optimization or transforms.

Adds deterministic offline inventory of every supported media reference, conservative duplicate analysis, and a deterministic R2 upload manifest. It does not claim media upload readiness, EmDash media-ID assignment, or post import readiness.

## Source media model

Discovery covers the media references the source schema actually supports:

| Source | Field | Count in repo | Notes |
|---|---|---|---|
| Post frontmatter | `heroImage` | 66 | Alt text from `heroImageAlt` |
| Post frontmatter | `authorImage` | 66 | No alt field in schema |
| Author profile | `avatar` | 23 | No alt field in schema |
| Portable Text | inline image nodes | 0 | `intermediate.imageReference` only; no inline image syntax in current content |

Total: 155 references.

Other frontmatter image-like fields are not part of the verified schema (`src/content.config.ts`) and are not invented. `heroImageAlt` is present on all 66 posts; no credit/copyright/license/creator/acquireLicensePage fields exist in the source schema, so none are inferred.

## Discovery

`collectMedia()` (`src/migration/analyze.ts`) walks normalized posts and authors and emits one `MediaReference` per occurrence, preserving:

- owning record `sourcePath`, `locale`, `slug`
- `field` (`heroImage`, `authorImage`, `avatar`, `intermediateNodes[i]`)
- verbatim source `value` (URL or path)
- `altText` when the schema provides it
- preserved attribution fields when present (`caption`, `creditText`, `copyrightNotice`, `creator`, `license`, `acquireLicensePage`)
- declared media type when the source states one (never in current content)

Repeated references are never collapsed during discovery; one entry per occurrence.

## Classification

`buildMediaInventory()` (`src/migration/media.ts`) assigns exactly one classification per reference:

- `external-http-url` — absolute `http:`/`https:` URL; validated structurally only
- `local-repo-asset` — path resolves to a readable regular file inside the repository
- `relative-asset-path` — relative path that does not resolve
- `absolute-local-path` — site-absolute (`/…`) or Windows-absolute path that does not resolve
- `data-uri` — embedded `data:` asset
- `unsupported-scheme` — any other scheme (`ftp:`, `mailto:`, …)
- `missing-reference` — empty value
- `invalid-reference` — malformed URL or control characters
- `ambiguous-reference` — protocol-relative `//…` (external URL vs absolute path)

Current repository content: 155 `external-http-url` (hosts: `images.pexels.com` 129, `images.unsplash.com` 23, `pbs.twimg.com` 3). No local, invalid, unsupported, data-URI, or ambiguous references exist today.

## Local asset handling

- Candidate paths are resolved relative to the owning file directory, the repository root, and `public/`.
- Traversal is blocked: a resolved path outside the repository is reported as `path-traversal-blocked` and never read.
- Symlinks are detected with `lstat`. The target is resolved with `realpath` and must stay inside the repository; escapes are `symlink-escapes-repo` and blocked. Broken links are `symlink-broken`.
- Regular-file check, size, and SHA-256 are recorded only for verified in-repo files.
- macOS `/var` → `/private/var` aliases are resolved for containment checks while the referenced path stays the display path.

## External URL handling

- Structure is validated with `URL`; no network request is made. `externalUrlsFetched` is always 0.
- The original source URL is preserved verbatim in the machine-readable inventory.
- Hostname, path, extension, query presence, and fragment presence are recorded when available.
- Reachability, MIME type, content hash, and uniqueness are explicitly unverified offline.
- External references always require controlled retrieval before upload.

## Duplicate detection

Five distinct kinds, never merged across evidence types:

| Kind | Evidence | Mergeable |
|---|---|---|
| `exact-duplicate-reference` | Same record + field + verbatim value | no (duplicate diagnostic only) |
| `repeated-url` | Same verbatim external URL | yes |
| `normalized-url-equivalent` | Different raw URLs equal after documented normalization | yes |
| `identical-local-file` | Different repo paths, equal SHA-256 + size | yes |
| `unproven-similarity` | Same basename/extension, different URL/path/hash | no |

Current content: 28 `repeated-url` groups, 17 `normalized-url-equivalent` groups, 0 `identical-local-file` groups, 1 `unproven-similarity` group. 45 duplicate reference groups total.

Similar filename or display name alone never merges references. All references are preserved; groups only annotate.

## URL normalization rules

1. Lowercase scheme and hostname.
2. Drop default port (80 for `http`, 443 for `https`).
3. Drop the fragment: it does not identify a different HTTP resource.
4. Preserve the query string verbatim — parameter order and values are never rewritten.
5. Different query strings are never treated as equivalent.
6. Local equivalence is repository-relative POSIX path equality after safe resolution.
7. Identical local files group by SHA-256 plus size, not by name.

## Hashing

SHA-256 is computed from local file bytes only. External URLs are never downloaded, so they have no hash. `identical-local-file` requires equal SHA-256 and size at distinct repository paths.

## R2 key strategy

- Deterministic, content-addressed: `media/<sha256>[.<safe-extension>]`.
- Extension must match `^[a-z0-9]{1,8}$` and comes from the source path; it is preserved, never guessed.
- No randomness, timestamps, machine paths, record IDs, or locale in keys.
- A key is proposed only for a verified, hashed in-repo asset (`uploadReady`).
- The bucket name is not set (`null`) because no bucket is provisioned in this stage.
- **An R2 key is not an EmDash media ID.** No EmDash media ID is assigned in this stage.

Current content: 0 upload-ready references, 0 proposed R2 keys, 155 references needing controlled retrieval.

## EmDash 1.8.0 media compatibility

Evidence from the inspected `emdash@1.8.0` package:

- `contentCreateBody.data.featured_image` is an image field resolved to a media reference; it is not emitted offline.
- `contentCreateBody.seo.image` is a URL or `/_emdash/api/media/file/<storageKey>` — not a media ID.
- `bylineCreateBody.avatarMediaId` is a media ID string; no ID is fabricated.
- The inline Portable Text image node schema is not verified in the inspected build, so inline image references stay intermediate/blocking.

Field targets recorded in the report:

| Source field | EmDash target | Status |
|---|---|---|
| `heroImage` | `contentCreateBody.data.featured_image` (media reference) | not emitted offline |
| `avatar` | `bylineCreateBody.avatarMediaId` (media ID) | not emitted offline |
| `authorImage` | no verified posts field mapping | unresolved |
| inline image | Portable Text image node (schema unverified) | unresolved |

## Readiness

- `uploadReady` is true only for a verified, hashed in-repo file with no error findings.
- `requiresControlledRetrieval` is true for external URLs and unresolved local paths.
- `importReadyAfter` stays 0. Media diagnostics are enriched with inventory evidence (classification, SHA-256, proposed key, `emdashMediaId=unassigned`) but never resolved offline, because resolution requires an uploaded asset and a real EmDash media ID.

## Missing metadata

- Alt text is required only where the schema provides it (`heroImage`, inline images). It is never inferred. Current content: 0 missing alt text.
- Attribution is reported as incomplete only when the owner already declares attribution metadata. Current content: 0 applicable, 0 incomplete.
- Missing values are listed in `media-inventory-report.json` under `missingMetadata`.

## Unresolved references

Every reference that is not `uploadReady` appears in `unresolvedReferences` with its classification and finding codes. Current content: 155 external URLs awaiting controlled retrieval.

## Before/after diagnostics

Import-plan integration reports before/after metrics separately (`importPlanImpact`):

| Metric | Before | After |
|---|---|---|
| Media references | 155 | 155 |
| Media diagnostics | 221 | 221 |
| Media diagnostics resolved | — | 0 |
| Total unresolved diagnostics | 825 | 825 |
| Eligible ready | 0 | 0 |
| Import ready | 0 | 0 |
| Upload ready | — | 0 |
| Needs controlled retrieval | — | 155 |

Author/taxonomy/date/route/translation/unknown-field diagnostics are unchanged. Media inventory adds evidence, not resolution.

## Artifacts

Written to the dry-run output directory (default `.emdash/…`, untracked):

- `media-inventory.json` — every reference with classification, evidence, findings, duplicate group IDs, R2 proposal
- `media-inventory-report.json` — totals, classifications, duplicate groups, missing metadata, unresolved references, diagnostics, import-plan impact
- `media-inventory-report.md` — human-readable report with redacted URL query values
- `media-upload-manifest.json` — per-reference upload status, blockers, proposed key, `emdashMediaId: null`
- `media-duplicate-groups.json` — all duplicate groups

All artifacts use stable serialization and stable sorting. `generatedAt` is the literal `deterministic`. No timestamps, random IDs, or absolute machine paths.

## Security and privacy

- URL query values and fragments are redacted in human-readable output (`?<redacted>`, `#<redacted>`); the machine-readable inventory keeps verbatim values as evidence.
- Data URIs are truncated at the comma in display output.
- Path traversal and symlink escapes are blocked before any read.
- No network access, no uploads, no writes outside the output directory.

## Future upload requirements

A later write-mode stage must, with explicit approval and credentials:

1. Retrieve each external URL through an approved controlled fetcher.
2. Verify content type, size, and hash; reject unexpected types.
3. Upload to R2 under the deterministic key.
4. Create the EmDash media record and capture the returned media ID/storage key.
5. Map `featured_image`, `avatarMediaId`, and `seo.image` using the captured IDs.
6. Keep external URLs and R2 keys distinct from EmDash media IDs.

## Tests

`src/migration/media.test.ts` covers: post `authorImage` discovery, external/invalid/unsupported/ambiguous/data-URI/missing classification, local existence, traversal blocking, symlink inside/outside repo, SHA-256, identical-file grouping, repeated vs normalized URLs, query/fragment preservation, missing alt text, attribution preservation, deterministic R2 keys/manifests, artifact stability, import-plan integration, and no fabricated EmDash IDs or import readiness.

## Validation

Run under Node `v24.14.1`:

```bash
node --version
npm --version
npm ci
npx tsc --noEmit
npx vitest run src/migration/
npm run emdash:migrate:dry-run
npm run emdash:import-plan:dry-run -- --root . --out .emdash/import-plan-dry-run
git diff --check
```

Generators are run twice and their output directories compared for byte equality.
