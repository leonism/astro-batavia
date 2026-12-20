# EmDash Stage 3C — Schema + Content Mapping Resolution (Offline)

Date: 2026-12-20
Branch: `codex/emdash-stage-3c-schema-mapping`
Base: `origin/dev` (`c41993b`, PR #133 merged)

## Scope

Offline only. No EmDash imports/writes, no D1/R2 writes, no deploy/DNS/secrets, no production route/config changes.

## Verified EmDash 1.8.0 schema evidence

Source inspected: local `emdash@1.8.0` package (`dist/entry-lock-BIH1AI48.mjs`, `dist/astro/routes/api/openapi.json.mjs`, `dist/default-D-CbWGBh.mjs`).

- `contentCreateBody`: `data` required object; `slug? string|null`; `status? enum[draft]`; `bylines? [{bylineId,roleLabel?}]`; `locale?`; `translationOf?`; `seo?`; `taxonomies? Record<string,string[]>` (term slugs resolved in entry locale); `references?`; `publishedAt? datetime|null`; `createdAt? datetime|null`.
- `contentUpdateBody`: no `locale/translationOf`; has `_rev/authorId/overrideLock`.
- `ContentSeoInput`: `title<=200`, `description<=500`, `image` URL or `/_emdash/api/media/file/<storageKey>` (not media ID), `canonical` httpUrl, `noIndex` boolean.
- `bylineCreateBody`: `slug` required `^[a-z][a-z0-9-]*$`, `displayName` required, optional `bio/avatarMediaId/websiteUrl/userId/isGuest/locale/translationOf/customFields`.
- Taxonomy term: `id,name,slug,label,parentId,description?,locale,translationGroup`; `createTermBody` has `label` required, optional `slug/locale/translationOf`.
- Default posts collection: `title` (string, required), `featured_image` (image), `content` (portableText), `excerpt` (text); taxonomies `category`,`tag`.

## Source-to-destination mapping (key)

| Source                     | Destination                        | Type             | Rule                             | Status            | Evidence                      |
| -------------------------- | ---------------------------------- | ---------------- | -------------------------------- | ----------------- | ----------------------------- |
| post.title                 | data.title                         | string           | copy                             | verified          | contentCreateBody.data        |
| post body                  | data.content                       | PT blocks[]      | AST->PT; code-block docs blocked | conditional       | Stage 3A + schema             |
| post.description           | data.excerpt + seo.description     | string           | copy                             | verified          | schema/seed                   |
| post.slug (`en/blog/leaf`) | slug leaf + locale                 | string           | leaf only; preserve full route   | conditional       | contentCreateBody.slug/locale |
| post.lang                  | locale                             | localeCode       | copy en/es/ja                    | verified          | schema                        |
| post.pubDate               | publishedAt                        | datetime         | map only publishedAt             | conditional       | schema                        |
| post.pubDate               | createdAt                          | datetime         | not mapped                       | unsupported       | no evidence same value        |
| categories/tags            | taxonomies.* termSlugs             | string[]         | preserve source; do not emit     | unsupported       | schema requires termSlugs     |
| author ref                 | bylines[].bylineId                 | id               | preserve ref; no resolution      | unsupported       | bylines schema                |
| heroImage/alt              | featured_image/media               | media ref/id     | preserve; no upload/id map       | unsupported       | seed+seo                      |
| seo.canonicalURL           | seo.canonical                      | URL              | copy                             | verified          | ContentSeoInput               |
| seo.robots noindex         | seo.noIndex                        | bool             | conditional                      | conditional       | ContentSeoInput               |
| seo.image local path       | seo.image                          | URL/storage path | not mapped                       | unsupported       | ContentSeoInput image note    |
| author.slug/name/bio/lang  | byline slug/displayName/bio/locale | string           | copy/validate                    | verified          | bylineCreateBody              |
| author.avatar              | avatarMediaId                      | media id         | preserve; no upload/id map       | unsupported       | bylineCreateBody              |
| author guest status        | isGuest                            | bool             | omit; never infer                | verified decision | bylineCreateBody optional     |
| social/role/body/unknown   | none verified                      | varies           | preserve unresolved              | unsupported       | bylineCreateBody              |

## Diagnostic classification (all accounted for)

Baseline Stage 3B unresolved diagnostics: **814** (0 errors, 814 warnings). After Stage 3C: **814** (classified; no silent suppression). Import-ready remains **0**.

| Category                           | Diagnostics | Status/disposition                                                                                                        |
| ---------------------------------- | ----------: | ------------------------------------------------------------------------------------------------------------------------- |
| author                             |         273 | mapped/preserved: isGuest omission verified; authorRef/avatar/social/role/body/authorImage/authorURL preserved unresolved |
| dates                              |         120 | pubDate->publishedAt only (createdAt omitted, source preserved); editDate preserved unresolved                            |
| media                              |         120 | preserved; no upload/ID mapping; future upload manifest required                                                          |
| taxonomy                           |         120 | preserved; termSlug resolution required; no emit/no merge                                                                 |
| unknown-or-unsupported-frontmatter |         121 | preserved; no verified default post field mapping (comment/keywords/unknownFrontmatter, etc.)                             |
| routes-slugs                       |          60 | leaf+locale mapped conditionally; full route preserved                                                                    |

(Counts from generated `mapping-report.json` in dry-run output.)

## Media

- 89 media references inventoried (Stage 3A report).
- Corrected classification (mutually exclusive): external URLs 89, local available 0, missing local 0, needs manual review 89.
- External URLs are not counted as missing local files. Missing-local means local path reference whose file is absent.
- No R2 upload, no hashing against remote, no asset creation.
- Future write stage: build upload manifest, upload/capture IDs or storage keys, map `featured_image`/`avatarMediaId`/`seo.image` with verified shape.

## Taxonomy

- Source categories/tags preserved. Not emitted to EmDash `taxonomies` because schema expects term slugs resolved in locale and no verified term ID/slug resolution exists.
- No duplicate creation/merge.

## Routes/slugs/localization

- Supported locales: `en`, `es`, `ja`.
- Source locale-prefixed slugs/routes preserved. Destination slug is leaf; locale separate.
- Destination collision detection: evaluated over eligible records by destination identity: posts `posts|<locale>|<slug>`, authors `author|<locale-or-n/a>|<slug>` (`n/a` only when author locale missing). Current result: evaluated=true, collisionCount=0, collisions=[].
- 22 translation candidates remain unlinked (`translationOf` never auto-set). No similarity-based linking.

## Author mapping

- Authors mapped to byline-profile payloads only. No user accounts, no guest inference, no invented data.
- `isGuest` omitted; avatar/social/role/bodyMarkdown/unknown fields preserved unresolved.

## Import-readiness criteria

Record is import-ready only when: eligible payload, no unresolved mappings requiring external resolution/verification, verified IDs/routes/media/taxonomy/translation decisions complete. Current: **0 import-ready** (83 eligible with unresolved, 6 excluded).

## Tests

- `src/migration/migration.test.ts` + `src/migration/import/import.test.ts` (includes Stage 3C mapping-report assertions).
- Full dry-runs: Stage 3A, Stage 3B import plan (now also emits mapping-report.json/md).

## Known limitations / next stage (3D)

- Resolve byline IDs (create/lookup) and authorRef mapping.
- Media upload manifest + media ID mapping.
- Taxonomy term resolution/creation per locale.
- Confirm slug/route behavior on real EmDash target.
- Verified translationOf linking only with evidence.
- Code-block PT support for 6 blocked docs.
- Write-mode idempotent importer with checkpoints/audit (still no unapproved remote side effects).
