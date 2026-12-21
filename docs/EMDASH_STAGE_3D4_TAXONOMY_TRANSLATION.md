# EmDash Stage 3D-4: Taxonomy and Translation Resolution

## Scope

Offline resolution layer for Stage 3A/3B/3C migration artifacts. No remote EmDash writes, no Cloudflare/D1/R2, no source content edits.

## Source model (verified)

- `src/content.config.ts` blog schema: `categories: z.array(z.string())`, `tags: z.array(z.string())` (labels, not slugs).
- Real corpus (`src/content/blog/{en,es,ja}`): 66 posts, 3 category labels total (`Blog`, `Artículo`, `ブログ`), 100 unique tag labels across locales (70 en, 70 es, 75 ja; en/es label sets identical, ja mostly localized).
- Stage 3A normalized post fields used: `sourceId`, `sourcePath`, `locale`, `slug`, `title`, `description`, `authorRef`, `pubDate`, `editDate`, `categories`, `tags`, `seo.canonicalURL`, `heroImage`.

## EmDash 1.8.0 schema evidence (local package inspect)

Package: `emdash@1.8.0` (`/tmp/emdash-inspect2/package`, also present in node_modules).

- `contentCreateBody.taxonomies?: Record<string, string[]>` — "Taxonomy term assignments as { taxonomyName: [termSlug, ...] }, resolved in the entry's locale." (`dist/entry-lock-BIH1AI48.mjs` schema).
- `contentCreateBody.locale?: localeCode`; `contentCreateBody.translationOf?: string`.
- `createTermBody`: `{ slug?, label required, parentId?, description?, locale?, translationOf? }`.
- `termSchema`: `{ id, name, slug, label, parentId, description?, locale, translationGroup }`.
- Migration `082_taxonomy_translation_locale_unique`: unique `(translation_group, locale)` where `translation_group IS NOT NULL`.
- Migration `045_taxonomy_parent_group`: `parent_id` stores parent translation_group (locale-agnostic concept).
- Taxonomy defs: category/tag seeded (`src/seed/default.ts`), defs also carry locale/translationGroup.
- Content translations: migration `080_content_translation_locale_unique` unique `(translation_group, lower(locale))` for active rows; content repo create resolves `translationOf` to source translation_group and rejects duplicate locale.
- `contentTranslationSchema` exposes `id, slug, title, status, locale, translationGroup`.

## Taxonomy resolution

### Identity model

- Source identity: `taxonomyType + locale + originalLabel(NFC)`.
- Destination proposal: `taxonomyDef` (`category`/`tag`) + destination locale (= source locale) + proposed term slug.
- No remote EmDash term IDs assigned (`remoteTermId=null`, `remoteRecordVerified=false`).

### Slug rule (deterministic, local/offline)

Unicode NFKD → strip combining marks → lowercase → replace non-`[a-z0-9]` runs with `-` → trim `-`. If empty, fallback `term-<sha256(label).slice(0,8)>`. EmDash may derive slugs differently when creating remote terms; mapping is a proposed identity, not a remote record.

### Collision / ambiguity rules

- Same type+locale+proposedSlug from different original labels => `slug-collision` (unresolved). No merge.
- Empty slug => unresolved.
- Same label string in different locales => separate locale-scoped mappings (no cross-locale merge).
- Duplicate source term references are preserved and counted.

### Import-plan integration

- `buildImportPlan` accepts `taxonomy` resolution.
- Fully resolved taxonomy type (all labels resolved, no collisions) emits `payload.taxonomies.<def> = [termSlug...]`.
- Any unresolved label keeps `taxonomy-category` / `taxonomy-tag` diagnostic; no partial payload emit for that type.
- Original source labels preserved in `preserved.categoriesSource/tagsSource`; mapping evidence preserved in `preserved.taxonomyMappingEvidence`.

## Translation resolution

### Candidate model

- Seed grouping: Stage 3A slug-tail key (weak signal only).
- Evidence compared per pair: slug-tail match (weak), filename basename match (weak), authorRef match, pubDate match, heroImage match, title/description differences (translation-compatible), canonical path differences, missing locales, locale collisions/inconsistencies.
- Classifications: `strong`, `partial`, `conflicting`, `missing`, `independent`.
- `editorialStatus` always `pending`. `approved` always `false`. `translationGroupId` always `null`. `translationOfAssignments` all `null`.

### Restrictions enforced

- No automatic `translationOf`.
- No linking by filename/slug match alone.
- No title-only equivalence.
- No fictional groups; no source edits.
- Unreviewed candidates are never treated as approved.

## Artifacts

Migration dry-run / import-plan dry-run emit:

- `taxonomy-inventory.json`
- `taxonomy-mapping.json`
- `taxonomy-resolution-report.json`
- `taxonomy-resolution-report.md`
- `taxonomy-collisions.json`
- `translation-inventory.json`
- `translation-candidate-mapping.json`
- `translation-resolution-report.json`
- `translation-resolution-report.md`
- `translation-editorial-review.json`

## Diagnostics impact (real repo)

- Taxonomy: 3 category terms + 100 tag terms resolved (103/103), 0 collisions, 0 unresolved. Import-plan taxonomy diagnostics reduced from 132 to 0.
- Translation: 22 candidates analyzed (strong 22 by current evidence), 0 auto-approved, 0 `translationOf` assigned. Stage 3A adds 66 explicit `translation-candidate-unverified` warnings (one per localized record) so editorial review remains visible.
- Total unresolved import diagnostics: 825 before -> 693 after (taxonomy 132 resolved). Import-ready remains 0.

## Known limitations

- Proposed term slugs are local deterministic slugs, not EmDash-created term IDs/records.
- Strong translation candidates still require human editorial approval and real remote IDs before any `translationOf` link.
- Canonical URL mismatches in source (some locales point to different localized URL paths) are recorded as evidence, not auto-resolved.
- No remote taxonomy term creation/lookup; write mode must create/verify terms.
