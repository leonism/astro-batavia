# EmDash Migration Stage 3B: Offline Import Adapter

- Branch: `codex/emdash-stage-3b-import-adapter`
- PR: (this PR)
- Date: 2026-04-04
- Status: offline dry-run adapter only (no remote import, no media upload, no Cloudflare changes)

## Verified EmDash contract (evidence)

Verified against EmDash `1.8.0` (pinned by PR #130 PoC: `emdash@1.8.0`, `@emdash-cms/cloudflare@1.8.0` in `origin/codex/emdash-stage-1-poc:package.json`).

- Content API shape (`_emdash/api/content/{collection}`) and schemas: `contentCreateBody`, `contentUpdateBody`, `contentItemSchema` in `emdash@1.8.0` package (`dist/astro/routes/api/openapi.json.mjs`, `dist/entry-lock-BIH1AI48.mjs`).
  - `contentCreateBody`: `data` (record), optional `slug`, `status` (`draft` only), `bylines` (`bylineId`), `locale`, `translationOf`, `seo`, `taxonomies`, `references`, `publishedAt`, `createdAt`, `migrateBlocks`, `replaceBlocks`.
  - `seo`: `title?`, `description?`, `image?` (URL or `/_emdash/api/media/file/<storageKey>`, not media ID), `canonical?`, `noIndex?`.
  - `bylines`: requires `bylineId` (no name-based create/resolve in content create payload).
- Default seed collection (`dist/default-D-CbWGBh.mjs`): `posts` fields `title` (string, required), `featured_image` (image), `content` (portableText), `excerpt` (text); taxonomies `category` (hierarchical), `tag` (non-hierarchical).
- Byline create schema (`bylineCreateBody`): `slug`, `displayName`, optional `bio/avatarMediaId/websiteUrl/userId/isGuest/locale/translationOf/customFields`.

Unverified / not assumed: remote write auth flow, media upload ID shape for `featured_image` field, byline ID resolution by name, translationOf target ID mapping, code-block portable text schema, term auto-creation behavior.

## What this stage does

- Reads Stage 3A normalized output (deterministic re-run of Stage 3A pipeline) and manifest status.
- Converts eligible records into verified EmDash-compatible **offline** payloads.
- Excludes all blocked/invalid Stage 3A records from import readiness.
- Preserves source-to-destination mapping and stable idempotency keys.
- Emits `import-plan.json`, `import-report.json`, `import-report.md`.
- No network calls. No remote EmDash writes. No R2/media uploads.

## Field mapping (verified)

Posts (`targetCollection: posts`, `targetKind: content`):

- `data.title` <- post title
- `data.content` <- `verifiedPortableText` only (no intermediate nodes)
- `data.excerpt` <- description
- `slug` <- source slug
- `locale` <- locale
- `status` <- `draft` (safe default; publish is separate endpoint)
- `publishedAt`/`createdAt` <- `pubDate` when present
- `seo.description` <- description
- `seo.canonical` <- `seo.canonicalURL`
- `seo.noIndex` <- true when robots contains `noindex`
- `taxonomies.category/tag` <- categories/tags

Authors (`targetKind: byline-profile`, offline byline payload only):

- `slug`, `displayName`, `bio`, `isGuest:true`, `locale?`
- No auth user creation.

## Explicitly not mapped / preserved as unresolved

- `authorRef` (name) -> no bylineId resolution (no remote lookup/create). Preserved.
- `heroImage` / `featured_image` -> no media upload/ID mapping. Preserved.
- `seo.image` local path -> not mapped (schema requires URL or `/_emdash/api/media/file/<storageKey>`).
- `translationOf` -> never auto-set (candidates unverified).
- `comment`, `readingTime`, `keywords`, `faqs`, `review`, license/credit fields, `authorImage/authorURL/editDate`, unknown frontmatter -> preserved in record, no invented EmDash field.
- Blocked docs (6) -> excluded (including 9 unverified code-block diagnostics).
- Media refs (89) -> inventoried by Stage 3A only; not uploaded.

## Idempotency / safety

- Idempotency key: `sha256(adapter + sourceId + sourceHash)` (stable).
- Source-to-destination mapping records sourceId/sourcePath/sourceHash/target/plannedRecordId/idempotencyKey.
- Duplicate idempotency key => error diagnostic.
- Dry-run only; no write mode.
- Future write-mode prerequisites (not implemented): verified EmDash auth/token, byline ID resolution table, media upload + image field mapping, term creation policy, translation verification, create-vs-update conflict policy, resumable checkpoint/audit log.

## Run

```bash
npm run emdash:import-plan:dry-run -- --root . --out .emdash/import-plan-dry-run
```

## Fresh dry-run counts (actual)

- Discovered: 89
- Eligible: 83
- Excluded: 6
- Unsupported: 0
- Posts eligible: 60
- Authors eligible: 23
- Blocked by Stage 3A: 6
- Unresolved field warnings: 551
- Translation candidates (unverified, not linked): 22
- Exit: 0 (no invariant errors; exclusions are reported)

## Known limitations

- No remote EmDash connectivity/writes.
- No byline resolution/creation.
- No media upload or featured_image ID mapping.
- No translation linking.
- 6 blocked code-block docs remain excluded until EmDash code-block schema is verified and mapped.
