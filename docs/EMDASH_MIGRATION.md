# EmDash Migration

## Status

- Stage: **0 — Architecture and content audit (documentation only)**.
- Application implementation: **none** in this stage.
- Base branch (authoritative): `dev` (`origin/dev` @ `e699eda1a24f2138dca3523e4c4c21bc94dc30b9` at audit time; re-verify before execution).
- Working branch: `codex/emdash-stage-0-architecture-audit`.
- PR target: `dev` (never `main`).

## Approved decisions (constraints)

| Decision                 | Direction                                                                     |
| ------------------------ | ----------------------------------------------------------------------------- |
| Hosting                  | Cloudflare Workers                                                            |
| CMS                      | EmDash                                                                        |
| Editorial content format | Portable Text                                                                 |
| CMS scope                | All editorial content and public content pages                                |
| Database                 | Cloudflare D1                                                                 |
| Media storage            | Cloudflare R2                                                                 |
| Frontend                 | Keep existing Astro app                                                       |
| Styling                  | Preserve existing design system, Tailwind config, typography, visual identity |
| Locales                  | `en`, `es`, `ja`                                                              |

Target architecture: **EmDash owns editorial content/publishing. Astro owns presentation/routes/templates/app behavior. Cloudflare Workers runs Astro + EmDash runtime.** CMS migration + hosting transition, not redesign.

## Current architecture (verified)

- Astro `^7.5.2`, Node `>=24` (`package.json` engines, `.nvmrc` 24).
- `astro.config.mjs`: `output: 'static'`, `site=https://astro-batavia.pages.dev`, sitemap integration, mdx/sitemap/partytown/htmlMinifier, `@` alias.
- Content (file-based): `src/content.config.ts` defines `blog` + `authors` (glob loaders).
  - Blog: `src/content/blog/{en,es,ja}` — **22 / 22 / 22 files** (66 total).
  - Authors: `src/content/authors` — **23 files**.
- Data access: `src/services/BlogService.ts` (`getCollection`/`CollectionEntry`) + `ContentService`/`SEOService`/`SchemaService`.
- Pages/routes (Astro): home `[lang]/index.astro`, blog index/pagination+detail `[lang]/blog/[slug].astro`, tags `[lang]/blog/tags/[...page].astro`, authors `[lang]/blog/authors/[...page].astro`, search, static pages `en|es|ja/{about,services,contact,privacy,terms,cookies}.astro`, `404`, root redirect, `feed.rss.ts`, `sitemap-index.xml.ts`, `sitemap-0.xml.ts` (hand-rolled, partial), API `api/search-index.ts`, markdown/text endpoints `[slug].md.ts`, `[slug].txt.ts`, authors md/txt.
- Middleware `src/middleware.ts`: `/en` redirect + Accept `text/markdown` negotiation (Turndown/JSDOM) on non-prerendered responses.
- Build pipeline: `astro build && tsx scripts/post-build-sitemap.ts && tsx scripts/generate-markdown.ts && tsx scripts/compress.ts` (`build:only` = astro build only). Post-build scripts assume `dist/` exists.
- Search: static/client feature under `src/features/search/*` + `/api/search-index` JSON.
- SEO: `SEOService`/`SchemaService`, canonical/hreflang/OG/Twitter/JSON-LD/robots in layouts/components.

## Technical compatibility (verified, Stage 0 - no install)

Evidence sources: official EmDash docs (`/existing-project/`, `/deployment/cloudflare/`), Astro EmDash CMS guide, npm registry (`npm view`), local `package.json`.

| Component                | Current / required   | Proposed (verified)                                                                                                               | Evidence                                                                                                                                      |
| ------------------------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Astro (repo)             | `astro@^7.5.2`       | keep 7.5.x for Stage 1 PoC (>=7.5.0)                                                                                              | local `package.json`; `@astrojs/cloudflare@15.0.0` peer `astro:^7.5.0`                                                                        |
| Node                     | `>=24` (`.nvmrc` 24) | Node 24.x                                                                                                                         | local; EmDash docs: Node 22.16+; if Astro 7.4+ use Node 22.23.4+                                                                              |
| EmDash                   | n/a                  | `emdash@1.8.0`                                                                                                                    | npm registry; peer deps: `astro>=6.0.0-beta.0`, `react>=18`, `react-dom>=18`, `@astrojs/react>=5.0.0-beta.0`                                  |
| EmDash Cloudflare pkg    | n/a                  | `@emdash-cms/cloudflare@1.8.0`                                                                                                    | npm registry (Cloudflare D1/R2 adapters + worker helpers per docs)                                                                            |
| Astro Cloudflare adapter | n/a                  | `@astrojs/cloudflare@15.0.0` (v15 path)                                                                                           | npm registry; peers `astro:^7.5.0`; EmDash CF docs show v15 `cloudflare.config.ts` + `cf deploy --prebuilt` and v14 `wrangler.jsonc` fallback |
| React integration        | n/a                  | `@astrojs/react@7.1.10` + `react@^18`/`react-dom@^18`                                                                             | npm registry; EmDash requires React for admin UI                                                                                              |
| Cloudflare CLI           | n/a                  | `cf@^1.1.0` (v15 path)                                                                                                            | EmDash CF docs prerequisite for `@astrojs/cloudflare` 15                                                                                      |
| CF runtime features      | n/a                  | `nodejs_compat`, D1 binding, R2 binding, Cron Trigger, `EmDashRoom` DO (co-editing), optional Worker Loader for sandboxed plugins | EmDash CF docs                                                                                                                                |

Required config/files (per docs, Stage 1): `astro.config.mjs` (server output + cloudflare adapter + react + emdash integration), `src/live.config.ts` (`defineLiveCollection` + `emdashLoader()`), `src/worker.ts` (export EmDashWorker/EmDashRoom/EmDashRoomSite/PluginBridge), `cloudflare.config.ts` (v15) or `wrangler.jsonc` (v14), D1/R2 bindings, `.env` `EMDASH_ENCRYPTION_KEY`.

Known limitations / unresolved:

- `@astrojs/cloudflare@15.0.0` peer requires `astro ^7.5.0` (narrow) while EmDash allows broader Astro; Stage 1 must confirm no runtime mismatch with Astro 7.5.2.
- Adapter v15 config path (`cloudflare.config.ts` + `cf`) differs from v14 (`wrangler.jsonc` + `wrangler`); choose one by installed adapter version (target v15).
- Node 24 is above EmDash minimum but must be validated in Workers/CI build image.
- D1/R2 behavior (limits, consistency, media public access) and auth/session in Worker runtime need Stage 1/2 validation.
- Co-editing DO, sandboxed plugins/Worker Loader are optional; do not enable without requirement.

## Target architecture (proposed)

- Astro **server output** + official `@astrojs/cloudflare` adapter (version chosen to match EmDash docs; do not mix v14 wrangler-style with v15 cloudflare.config style).
- EmDash Astro integration + React integration (admin UI) + EmDash live collection config.
- Content read via EmDash live collections / content-repository abstraction (Astro owns rendering).
- Cloudflare Worker entry (`src/worker.ts`) + Cron Trigger (scheduled publishing/maintenance).
- Bindings: D1 (content), R2 (media). Separate staging/prod Worker+D1+R2+secrets.
- `src/live.config.ts` for EmDash live collections; seed config for bootstrap; secrets for EmDash encryption key (backup required).

## Migration scope

In: posts, authors, static editorial pages, global nav/footer/site/contact/social/SEO defaults/menus/taxonomies/redirects/newsletter copy, media, metadata, localized routes/translations, search/rss/sitemap/md-txt/structured data compatibility. Out: redesign, new product features, dependency upgrades in Stage 0.

## Non-goals (Stage 0)

No installs, no config/runtime code changes, no content rewrites, no Cloudflare resources, no production changes, no data import.

## Implementation phases (dependency order)

- **Stage 0 (this):** audit + docs only. Exit: docs complete, reviewed.
- **Stage 1:** EmDash PoC (isolated): integration/admin/PT/blocks/locales/representative conversion. Exit: fixtures render with accepted fidelity.
- **Stage 2:** Cloudflare infra: Workers/D1/R2 staging+prod, bindings, secrets, cron, deploy workflow. Exit: staging worker runs, D1/R2 bound, cron fires.
- **Stage 3:** CMS model + migration tooling: schema/blocks/menus/settings/relations/idempotent import. Exit: dry-run import idempotent, manifest/report produced.
- **Stage 4:** Astro+EmDash integration: server output, adapter, live collections, content-repository abstraction. Exit: pages render from EmDash in staging.
- **Stage 5:** Feature compatibility: search/SEO/JSON-LD/md+txt/rss/sitemap/authors/tags/related/prev-next/caching. Exit: parity checks pass.
- **Stage 6:** Cutover + Decap ref verification: final sync, staging verify, move prod to Workers, confirm no obsolete CMS refs. Exit: prod serves from Workers, URLs preserved.
- **Stage 7:** Hardening/ops: tests, security, perf, backup/recovery, monitoring, runbooks. Exit: acceptance criteria met.

## Risks & mitigations

| Risk                                                                            | Impact                    | Mitigation                                                                                      |
| ------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------- |
| Static->server rendering breaks build-time assumptions                          | broken routes/features    | inventory `getStaticPaths`/dist scripts; replace with runtime/SSR-safe equivalents in Stage 4/5 |
| MDX custom components not representable in PT                                   | content loss              | PT+custom blocks; compatibility matrix; manual review for unsupported                           |
| URL/slug drift                                                                  | SEO loss                  | preserve slugs; redirect plan for any justified change; parity tests                            |
| Translation links guessed by filename                                           | wrong hreflang            | verify mapping from content/frontmatter; never auto-link by filename alone                      |
| Draft leakage                                                                   | publish sensitive content | published-only public queries, cache bypass for previews, auth-gated admin                      |
| D1/R2/env mismatch                                                              | data loss/outage          | separate staging/prod, secret backup, restore drills                                            |
| Sitemap currently partial (hand-rolled)                                         | SEO regression            | replace with full route/content-aware sitemap in Stage 5                                        |
| Post-build dist scripts (`generate-markdown`, `compress`, `post-build-sitemap`) | fail under Workers SSR    | rework to runtime endpoints/build-adapter-compatible steps; keep behavior                       |
| Deployment ownership unclear (GH Pages workflow vs README badges)               | wrong cutover             | external verification before Stage 6                                                            |

## Rollback principles

- Keep source Markdown/MDX untouched until after verified prod cutover + stability window.
- Staging proves each phase before prod; prod cutover reversible by DNS/Worker route revert to previous origin.
- Idempotent imports; D1/R2 backups before final sync/cutover.
- No destructive contraction (delete source content) without explicit authorization.

## External verification required

- Actual production host/DNS/Cloudflare account & zone controlling `astro-batavia.pages.dev` / custom domain.
- Whether Cloudflare Pages is connected; whether GH Actions `static.yml` is the real prod deploy.
- Cloudflare plan limits (D1/R2/Workers/cron/DO) for expected load/migration.
- EmDash current stable version + adapter version compatibility matrix (Cloudflare guide v14 vs v15 path).
- Secret owner for EmDash encryption key backup.
