# EmDash Stage 3B — Offline Import Adapter / Plan (Dry-Run)

Date: 2026-12-20
Branch: `codex/emdash-stage-3b-import-adapter`
PR: https://github.com/leonism/astro-batavia/pull/133 (open, unmerged)

## Scope (offline only)

- Reads Stage 3A normalized records + manifest (`buildManifest`/normalization output).
- Emits deterministic EmDash import plan + report. No remote EmDash calls, no R2/media upload, no Cloudflare.
- No PR #130/#131 changes. No production Astro routes/config changes.

## Verified EmDash 1.8.0 contract evidence

- PoC pin (unchanged): `emdash@1.8.0`, `@emdash-cms/cloudflare@1.8.0` (`origin/codex/emdash-stage-1-poc:package.json`).
- `contentCreateBody` (verified): `data` required object; optional `slug? string(min1,max200,trim)`, `status? draft|published|scheduled|archived`, `locale?`, `seo? {title,description,image,canonical,noIndex}`, `taxonomies? Record<string,string[]>` (term slugs, resolved in locale), `bylines?`, `references?`, `publishedAt?/createdAt?` datetime, `translationOf?` (NOT auto-set). Source: `emdash@1.8.0` `dist/astro/routes/api/openapi.json.mjs` + `dist/entry-lock-BIH1AI48.mjs`.
- `bylineCreateBody` (verified): `slug` required `^[a-z][a-z0-9-]*$`, `displayName` required, optional `bio/avatarMediaId/websiteUrl/isGuest/locale`. Source: same package.
- Default seeded posts collection (verified): `title` string required, `featured_image` image, `content` portableText, `excerpt` text; taxonomies `category`, `tag` (`type: select`). Source: `dist/default-D-CbWGBh.mjs`.

## Mappings (verified / conservative)

| Source                            | Destination                                                         | Status                                                                                                            |
| --------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| post `title`                      | `data.title`                                                        | verified                                                                                                          |
| post portable text                | `data.content` (Portable Text blocks)                               | verified shape; code-block docs excluded by Stage 3A                                                              |
| post `description`                | `data.excerpt` + `seo.description`                                  | verified fields                                                                                                   |
| post source slug `en/blog/<leaf>` | `slug=<leaf>`, `locale=en`; full source slug + route hint preserved | conservative (avoids locale/prefix duplication); route strategy must be confirmed before write mode               |
| `pubDate`                         | `publishedAt`/`createdAt` (ISO)                                     | mapped; write-mode auth/permission implications unresolved                                                        |
| `draft`                           | `status:'draft'` always (offline safe)                              | conservative                                                                                                      |
| categories/tags                   | **not emitted** as `taxonomies`                                     | source values preserved + unresolved warning; EmDash expects term slugs resolved in locale; no term create/lookup |
| `authorRef`                       | preserved only                                                      | unresolved (no byline ID resolution)                                                                              |
| `heroImage`/alt                   | preserved only                                                      | unresolved (no media upload/ID mapping)                                                                           |
| unknown frontmatter/extra fields  | preserved in plan record                                            | unresolved                                                                                                        |
| author profile                    | byline create payload (`slug,displayName,bio,isGuest,locale`)       | slug validated against EmDash pattern; avatar/social/role/body unresolved                                         |

## Eligibility semantics

- `eligible` = payload structurally valid against verified EmDash contract (offline). **Not** the same as remote-import-ready.
- `eligibleWithUnresolved` = eligible but has unresolved fields requiring manual/external resolution.
- `eligibleReady` = eligible with no unresolved fields (none expected until media/byline/taxonomy/slug-route resolution exists).
- `importReady` = `false` for all records in Stage 3B.1 (offline; no remote IDs/resolution).
- `excluded` = Stage 3A blocked/invalid, or invalid required mapping (e.g. non-conforming byline slug).
- `unsupported` = unknown content type.

## Unresolved-field reporting

- All record-level unresolved warnings/errors are included in `import-report.json.diagnostics` (deduped, deterministic sort).
- Each diagnostic includes source path/locale/slug/construct/severity/reason/remediation.
- Report totals include `unresolvedFields`, `eligibleWithUnresolved`, `eligibleReady`, diagnostic counts.

## Limitations / unresolved

- 6 Stage 3A blocked docs (code-block PT schema unverified) remain excluded.
- No byline ID resolution / no byline create call.
- No media upload / no featured_image ID mapping.
- No taxonomy term resolution/creation; source labels preserved, not sent.
- No translation linking (`translationOf` never set); 22 candidates reported unverified.
- Slug mapping uses leaf slug + separate locale; destination route/prefix strategy must be confirmed against real EmDash project before write mode.
- Date fields mapped as provided; write-mode permissions for `createdAt`/`publishedAt` need verified EmDash auth context.

## Future write-mode prerequisites (not done)

- Verified EmDash auth + target project/environment.
- Idempotent remote lookup/create for bylines, media, taxonomy terms.
- Media upload -> media ID map; featured_image mapping.
- Confirm slug/locale/route behavior on real EmDash instance.
- Translation group linking only after verified target IDs.
- Resumable checkpoints + per-record remote audit log; dry-run then explicit apply.

## Dry-run

```bash
export PATH="/Users/gerryleonugroho/.nvm/versions/node/v24.14.1/bin:$PATH"
npm run emdash:migrate:dry-run -- --root . --out .emdash/migration-dry-run
npm run emdash:import-plan:dry-run -- --root . --out .emdash/import-plan-dry-run
```

Outputs: `import-plan.json`, `import-report.json`, `import-report.md`.
