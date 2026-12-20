# EmDash Stage 3D-2 — Offline Byline / Author Identity Resolution

Date: 2026-12-21
Branch: `codex/emdash-stage-3d2-byline-resolution`
Base: `origin/dev` (`cdd9659`)

## Scope

Offline only. No EmDash writes/imports, no D1/R2 operations, no uploads, no deploy/Cloudflare/secrets/DNS changes, no EmDash auth account creation, no translation auto-linking, no source Markdown/MDX edits, no diagnostic suppression, no fabricated author mappings.

Adds deterministic offline resolution from source author profiles and post author references to planned EmDash 1.8.0 byline records. Does not claim migration/import readiness.

## Source identity model

- Author profiles: `src/content/authors/*.md` (23 files). Schema in `src/content.config.ts`: `name`, `bio`, `avatar?`, `role?`, `social?`, `sameAs?`. No `slug`, `locale`, `userId`, `isGuest`, or `translationOf` fields.
- Normalized author (`src/migration/normalize.ts`): `sourceId = author:${slug}` where `slug` is the filename lowercased; `sourcePath` is repo-relative (`src/content/authors/...`).
- Posts: `src/content/blog/{en,es,ja}/*.{md,mdx}` (66 posts). Frontmatter carries `author` (display-name string), `authorURL`, `authorImage`. No separate author profile ID in the post schema.
- Existing site content-model resolution (`src/services/BlogService.ts` `getAuthorDetails`): matches `slugifyTag(author.data.name)` against profile name/id or an exact case-insensitive trimmed name. `slugifyAuthorName` in `src/migration/import/byline.ts` mirrors `src/i18n/utils.ts` `slugifyTag`.

Source inventory:

- 23 author profiles, 66 post author references (22 distinct authors, 3 posts each).
- 22 profiles referenced; 1 orphaned profile: `src/content/authors/astro-batavia-team.md` (referenced by no post).
- No duplicate profile display names, no duplicate source IDs, no duplicate destination slugs in current data.
- Conflicting metadata: 3 posts (`src/content/blog/{en,es,ja}/future-of-artificial-intelligence.mdx`) reference `Michael Rodriguez`, whose profile slug is `michael-rodriguez`, but `authorURL` points at `.../authors/dr-michael-rodriguez`.

## EmDash 1.8.0 schema evidence

Inspected `emdash@1.8.0` package locally (`npm pack emdash@1.8.0`):

- `package/dist/entry-lock-BIH1AI48.mjs` `bylineCreateBody`:
  `{ slug (required, /^[a-z][a-z0-9-]*$/), displayName (required), bio?, avatarMediaId?, websiteUrl?, userId?, isGuest?, locale?, translationOf?, customFields? }`.
- `bylineSummary`: `{ id, slug, displayName, bio, avatarMediaId, avatarStorageKey?, avatarAlt?, avatarBlurhash?, avatarDominantColor?, websiteUrl, userId, isGuest, createdAt, updatedAt, locale, translationGroup, customFields? }`.
- `contentCreateBody.bylines?: [{ bylineId: string (min 1), roleLabel? }]` (remote `bylineId` required at write time; cannot be populated offline).
- `package/src/bylines/index.ts`: `resolveBylineCredits` buckets credit entries and joins credits strictly per locale. Bylines are editorial credit records, not authentication users.

## Matching hierarchy

In order; first tier that yields candidates is used, never mixed across tiers:

1. Explicit author reference matching exact destination/source profile slug (case-sensitive, then case-insensitive).
2. Explicit author reference in post frontmatter matching profile `displayName` exactly (NFC/case-insensitive/trimmed).
3. Verified repo content-model rule: `slugifyTag(authorRef)` matches profile `name` slug or author file slug (`BlogService.getAuthorDetails` parity).
4. Manual mapping if needed: no automatic mapping is fabricated; unresolved refs stay unresolved with diagnostics.

Never matched: display-name similarity/partial/prefix, filename alone, locale alone. `authorURL` is corroboration/conflict metadata only; it is never an independent identity source.

Resolution statuses: `resolved`, `conflict`, `ambiguous`, `missing`. `importResolvable` is true only for `resolved` (no blocking conflict). Ambiguous/missing/conflicting references never choose an identity and keep the `authorRef` diagnostic in the import plan.

## Locale handling

- Post locale comes from its blog directory; profile locale only if explicitly present in normalized data (absent in current source profiles).
- If a candidate profile declares a locale, it only matches posts in the same locale. No fallback across locales. Locale mismatches are recorded as `locale-mismatch` conflicts.
- Multiple locale-specific profiles sharing a display name resolve per-post to the same-locale profile; a post with no compatible locale profile stays `missing`.
- `bylineCreateBody.locale` is copied only when the source profile has an explicit locale; otherwise omitted and recorded as an unresolved `locale` field. Destination byline locale must be confirmed at write mode (EmDash credits resolve per locale).
- EmDash `translationOf` is never inferred; no translation auto-linking.

## Collision and metadata-conflict detection

- Duplicate source identities (`sourceId`): error diagnostic `byline-duplicate-source-identity`; affected profiles not mapped (`payload: null`).
- Duplicate destination byline slugs: error diagnostic `byline-duplicate-destination-slug`; affected profiles not mapped.
- Duplicate display names: warning diagnostic `byline-duplicate-display-name`; references matching them become `ambiguous`.
- Invalid destination slug against EmDash pattern: error diagnostic / `byline-profile-invalid`; `payload: null`.
- Author URL slug mismatch on a resolved identity: `byline-reference-conflict` + `byline-author-url-conflict`; post reference status `conflict`, `importResolvable: false`.
- Orphaned profiles: info diagnostic `byline-orphaned-profile` + report section; profile remains mapped as an editorial byline (status `unreferenced`) but is flagged.
- Missing post author ref: warning diagnostic `byline-post-missing-author-ref`.

## Mapping rules

- `bylineCreateBody.slug` <- source profile slug (verified against `/^[a-z][a-z0-9-]*$/`).
- `bylineCreateBody.displayName` <- `author.name`.
- `bylineCreateBody.bio` <- `author.bio`.
- `bylineCreateBody.locale` <- `author.locale` only if explicitly present.
- Omitted (never invented): `avatarMediaId` (source avatar path/URL preserved, no R2/upload), `userId` (no auth account mapping), `isGuest` (never inferred), `translationOf` (no auto-linking), `websiteUrl` (not auto-selected from `social`), `customFields`.

Unsupported/preserved source metadata recorded per entry in `unsupportedMetadata`:

- `avatar`: no verified media ID mapping; preserved as source reference only.
- `social`: no verified byline field mapping (`websiteUrl` not auto-derived).
- `sameAs`: no verified byline field mapping.
- `role`: no verified byline field mapping; `customFields` not used without explicit decision.
- `bodyMarkdown`: no verified byline create-body mapping.
- `unknownFrontmatter`, author intermediate nodes: preserved, unresolved.

Destination collection is `bylines`; bylines are never auth accounts (no `userId`/`isGuest` inference, no account creation).

## Artifacts

Written to the import-plan dry-run output directory:

- `byline-mapping.json`: deterministic per-profile mapping entries and per-post references (`version`, `generatedAt: "deterministic"`, `stage: "3d2-byline-resolution"`, `emdashVersion: "1.8.0"`).
- `byline-resolution-report.json`: totals, diagnostics, conflicts, orphans, duplicates, post references, before/after import-plan impact.
- `byline-resolution-report.md`: human-readable report.

Stable ordering; no timestamps, random IDs, or machine paths. `generatedAt` is the literal `deterministic`.

## Import-plan integration (before/after)

`buildImportPlan` (`src/migration/import/adapter.ts`) runs byline resolution first and reuses it in `adaptPost`:

- Removes the `authorRef` unresolved diagnostic only for posts whose reference is unambiguous and conflict-free (status `resolved`).
- Keeps `authorRef` (with status/candidate/conflict detail) for ambiguous, missing, or conflicted refs.
- Preserves all other diagnostics, eligibility, and diagnostics unchanged.
- Attaches `bylineResolution` (status, resolved source identity/slug, candidates, conflicts) to each post record's `preserved` metadata.

Actual dry-run metrics on current repo:

- Byline resolution: 23 profiles, 66 post author references; 63 resolved, 3 conflicted, 0 ambiguous, 0 missing, 0 posts without `authorRef`; 3 unresolved references; 22 referenced profiles, 1 orphaned; 23 profiles mapped; 0 duplicate source identities / destination slugs / display names; 3 conflicting metadata entries.
- Import plan author diagnostics: 291 before -> 228 after.
- `authorRef` diagnostics: 66 before -> 3 after (63 resolved).
- Total unresolved diagnostics: 888 before -> 825 after.
- Import plan totals after: discovered 89, eligible 89, eligibleWithUnresolved 89, eligibleReady 0, excluded 0, unsupported 0, postsEligible 66, authorsEligible 23, blockedBySource 0, unresolvedFields 825, translationCandidatesUnverified 22.
- Import-ready count: 0 (not claimed ready).

## Tests

`src/migration/import/byline.test.ts` (13 tests): exact slug matching, explicit display-name identifier matching, canonical content-model rule, rejection of similarity matching, locale-aware resolution and no cross-locale fallback, missing refs and posts without `authorRef`, ambiguous duplicate display names, duplicate source identities, duplicate destination slugs, orphaned profiles, multiple posts per author, authors with no posts, conflicting `authorURL` metadata, verified field mapping and omission/inference guards, unsupported metadata preservation, deterministic manifest/report, integration with `buildImportPlan` (diagnostic removal and before/after metrics), and bylines-never-auth-accounts.

`src/migration/import/import.test.ts`: updated Stage 3B assertions for resolved `authorRef` behavior and asserts the three byline artifacts are emitted deterministically without machine paths or timestamps.

## Remaining blockers / not done

- EmDash `contentCreateBody.bylines` requires remote `bylineId`; offline stage cannot populate post->byline credits or create remote bylines/media.
- `avatarMediaId`, `websiteUrl`, `role`, `social`, `sameAs`, author body markdown, and profile locale remain unresolved/unsupported as documented.
- 3 `Michael Rodriguez` posts have `authorURL`/profile-slug conflict and stay unresolved until source metadata is reconciled or manually mapped.
- `astro-batavia-team.md` profile is orphaned; keep/remove requires manual confirmation.
- EmDash byline locale must be confirmed at write mode because byline credits resolve strictly per locale; destination locale is absent from source profiles.
- No remote writes or import readiness claimed.
