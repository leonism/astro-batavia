# EmDash Acceptance Criteria

Measurable gates per phase. No phase starts before prior gate passes.

## Stage 0 — Audit/docs (this Stage 0 audit revision; PR #129)

Baseline note: original audit baseline/starting point remains `origin/dev` `e699eda1a24f2138dca3523e4c4c21bc94dc30b9` (recorded). Current PR base for PR #129 is `dev` (same target branch).

- [x] `origin/dev` used as base; HEAD SHA recorded.
      Evidence: `git fetch origin --prune`; `git rev-parse origin/dev` = `e699eda1a24f2138dca3523e4c4c21bc94dc30b9` ("update:remove all things decap cms related"); branch `codex/emdash-stage-0-architecture-audit` created from `origin/dev`.
- [x] Docs exist/updated: `EMDASH_MIGRATION.md`, `EMDASH_ARCHITECTURE.md`, `EMDASH_CONTENT_MODEL.md`, `EMDASH_MIGRATION_MAPPING.md`, `EMDASH_ACCEPTANCE_CRITERIA.md`; `docs/README.md` updated.
      Evidence: `ls docs/EMDASH_*.md docs/README.md`.
- [x] Inventory counts match repo: blog 22/22/22, authors 23, 7 page families x3 locales.
      Evidence: `find src/content/blog/en -maxdepth 1 -type f | wc -l`=22 (same es/ja); `find src/content/authors -maxdepth 1 -type f | wc -l`=23; `find src/pages -type f` route inventory (21 locale static page files + `[lang]` pages/endpoints) mapped in `EMDASH_MIGRATION_MAPPING.md`.
- [x] All public routes/endpoints/scripts/integration surfaces listed with evidence.
      Evidence: complete route inventory in `EMDASH_MIGRATION_MAPPING.md` from `find src/pages -type f | sort`; integration surfaces listed in `EMDASH_MIGRATION.md`/`EMDASH_ARCHITECTURE.md` (`rg` refs = 80 for content-collection APIs).
- [x] MDX inventory completed for all 66 blog files (no sample-only scan).
      Evidence: full Python scan over `src/content/blog/*/*.{md,mdx}` recorded in `EMDASH_MIGRATION_MAPPING.md` (imports/JSX/HTML/curly/code fences/tables/images). Result: 63 mdx + 3 md; no imports/JSX/raw HTML/tables/body images; fenced code in 6 locale files (2 slugs).
- [x] Translation mapping audited for all 66 posts (22 slugs).
      Evidence: frontmatter comparison (`pubDate/draft/author/title`) across locales; 22/22/22 same-slug groups, no missing locale, no date/status/author diffs detected; all marked "candidate, verify content equivalence".
- [x] No app code/content/deps/config changed (docs-only).
      Evidence: `git diff --name-only origin/dev...HEAD` => only docs files.
- [x] `git diff --check` clean.
      Evidence: `git diff --check` exit 0.

## Commands/results (Stage 0)

| Command                                                      | Result                                                                                                                        |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `git fetch origin --prune`                                   | pass                                                                                                                          |
| `git rev-parse origin/dev`                                   | `e699eda1a24f2138dca3523e4c4c21bc94dc30b9`                                                                                    |
| `git status --short` / branch check                          | clean before edits; branch `codex/emdash-stage-0-architecture-audit`                                                          |
| `find src/content/blog/{en,es,ja} -maxdepth 1 -type f        | wc -l`                                                                                                                        | 22/22/22                                           |
| `find src/content/authors -maxdepth 1 -type f                | wc -l`                                                                                                                        | 23                                                 |
| `find src/pages -type f                                      | sort`                                                                                                                         | 33 files (includes `.DS_Store` non-route artifact) |
| Python full MDX/body scan (all 66)                           | pass; inventory in mapping doc                                                                                                |
| Python frontmatter translation audit (all 66)                | pass; 22 complete groups, 0 diffs                                                                                             |
| `npm view emdash version` / peers                            | `1.8.0`; peers `astro>=6.0.0-beta.0`, `react>=18`, `react-dom>=18`, `@astrojs/react>=5.0.0-beta.0`                            |
| `npm view @emdash-cms/cloudflare version`                    | `1.8.0`                                                                                                                       |
| `npm view @astrojs/cloudflare version` / peers               | `15.0.0`; peer `astro:^7.5.0`                                                                                                 |
| `npm view @astrojs/react version`                            | `7.1.10`                                                                                                                      |
| `pnpm exec prettier --check docs/EMDASH_*.md docs/README.md` | pass (after scoped format)                                                                                                    |
| `pnpm run format:check`                                      | **fails (pre-existing repo-wide)**: 109 files need formatting + Prettier warnings for `.astro` config; not changed by this PR |
| `git diff --check`                                           | pass                                                                                                                          |

## Known failures / external blockers

- Repo-wide Prettier check fails on pre-existing files; scoped docs formatting passes.
- EmDash redirects runtime API/docs page not fully verifiable via public guide URL (`/guides/redirects/` fetch unavailable); evidence used from release notes/search.
- Production Cloudflare/DNS owner unverified from repo.
- No packages installed; compatibility is doc/registry-verified only (Stage 1 must run actual install/build).

## Stage 1 — PoC

- [ ] EmDash runs in isolated env (no prod data).
- [ ] Post/author/page schemas created; PT renders for 3 fixture posts + 4 fixture pages.
- [ ] Locale + translation group behavior validated on sample.
- [ ] Unsupported MDX/features listed with decision (block/rewrite/manual).

## Stage 2 — Cloudflare infra

- [ ] Staging Worker+D1+R2 created and bound; prod created separately.
- [ ] Secrets set; EmDash encryption key backed up and restore-tested.
- [ ] Cron trigger fires scheduled publish/maintenance in staging.
- [ ] No staging binding points to prod resources.

## Stage 3 — Content model + migration tooling

- [ ] Idempotent import: rerun produces 0 duplicates (manifest hash/ids stable).
- [ ] 100% posts/authors/pages imported to staging or reported with reasons.
- [ ] Media refs valid; alt/credit/license preserved.
- [ ] Translation groups verified (no filename-only auto-link).
- [ ] Migration manifest + import report generated.

## Stage 4 — Astro+EmDash integration

- [ ] SSR on Workers serves home/blog/post/page/author/tag routes from CMS.
- [ ] Content-repository abstraction replaces direct collection calls in migrated surfaces.
- [ ] URL parity: existing slugs/routes resolve (diff against baseline URL list = 0 missing).

## Stage 5 — Feature compatibility

- [ ] Blog list/detail pagination correct (counts match CMS).
- [ ] Prev/next/related/featured deterministic and correct.
- [ ] Author/tag archives: counts and pages match.
- [ ] RSS validates; contains all published posts only.
- [ ] Sitemap includes all public canonical URLs (not partial); valid XML.
- [ ] Search returns expected locale results for seeded queries.
- [ ] `.md`/`.txt` endpoints return content for posts/authors; Accept negotiation behaves as specified.
- [ ] Canonical/hreflang/OG/Twitter/JSON-LD/robots match baseline (snapshot diff reviewed).
- [ ] Redirects/404 preserved.

## Stage 6 — Cutover

- [ ] Final content sync completed; delta report zero unresolved.
- [ ] Staging full regression pass green.
- [ ] Prod Worker serves traffic; DNS/route cutover recorded; rollback path tested.
- [ ] No obsolete Decap CMS refs (already removed) and no stale CMS endpoints exposed.
- [ ] Published-only guarantee verified (drafts 404/401 as designed).

## Stage 7 — Hardening/ops

- [ ] Automated tests cover routing/content mapping/SEO serializers.
- [ ] Draft leak test passes.
- [ ] Backup/restore drill for D1 and R2 documented and executed in staging.
- [ ] Performance baseline recorded (TTFB/LCP on key pages).
- [ ] Monitoring/logging/alerts/runbooks in place.
- [ ] Rollback procedure executed in drill or tabletop.

## Quality checks (Stage 0)

- `git diff --check` — pass.
- `pnpm run format:check` / lint — repo-wide Prettier check fails on pre-existing files (109) + config warnings; scoped docs check passes.
- No deps/lockfile/source/content changes.
