# EmDash Acceptance Criteria

Measurable gates per phase. No phase starts before prior gate passes.

## Stage 0 — Audit/docs (this)

- [ ] `origin/dev` used as base; HEAD SHA recorded.
- [ ] Docs exist: `EMDASH_MIGRATION.md`, `EMDASH_ARCHITECTURE.md`, `EMDASH_CONTENT_MODEL.md`, `EMDASH_MIGRATION_MAPPING.md`, `EMDASH_ACCEPTANCE_CRITERIA.md`; `docs/README.md` updated.
- [ ] Inventory counts match repo: blog 22/22/22, authors 23, 7 page families x3 locales.
- [ ] All public routes/endpoints/scripts/integration surfaces listed with evidence.
- [ ] No app code/content/deps/config changed (`git diff --name-only` shows docs only).
- [ ] `git diff --check` clean.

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
- `pnpm run format:check` / lint — run if available; record result (pre-existing failures documented).
- No deps/lockfile/source/content changes.
