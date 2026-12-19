# EmDash Architecture

## Current architecture (as-is)

```mermaid
flowchart LR
  A[Git repo content\nsrc/content/blog/*.{md,mdx}\nsrc/content/authors/*.md] --> B[Astro content collections\nsrc/content.config.ts]
  B --> C[BlogService/ContentService/SEOService\ngetCollection/getEntry]
  C --> D[Astro static routes/pages/components]
  D --> E[astro build (output: static)]
  E --> F[dist/]
  F --> G[post-build scripts\npost-build-sitemap.ts\ngenerate-markdown.ts\ncompress.ts]
  G --> H[Static hosting target? (see discrepancy)]
  I[src/middleware.ts] -. runtime negotiation .-> D
```

### Runtime/build facts

- `astro.config.mjs`: `output:'static'`, site `https://astro-batavia.pages.dev`, integrations mdx/sitemap/partytown/htmlMinifier, markdown shiki + `unified()` processor, `@` alias.
- `src/middleware.ts`: redirects `/en` -> `/`; for non-prerendered requests with `Accept: text/markdown` converts HTML->Markdown (Turndown/JSDOM). Also contains `/admin` noindex header logic only if matched (no admin now).
- Routes (actual): localized blog index/detail/pagination (`[lang]/blog/[slug].astro`, handles post + page-2+ pagination), tags `[...page].astro`, authors `[...page].astro`, search, per-locale static pages (`en|es|ja` about/services/contact/privacy/terms/cookies), home `[lang]/index.astro`, root index, 404, `feed.rss.ts`, `sitemap-index.xml.ts`, `sitemap-0.xml.ts` (hand-rolled partial), `api/search-index.ts`, markdown endpoints `blog/[slug].md.ts`, authors md/txt, post txt.
- Post-build: sitemap stylesheet/copy (`post-build-sitemap.ts`), HTML->.md + alternate link injection (`generate-markdown.ts`), gzip/brotli/zstd compression (`compress.ts`) — all assume `dist/`.
- Search: `src/features/search/*` + `/api/search-index` (build/runtime endpoint currently sourced from collections).

## Target architecture (proposed)

```mermaid
flowchart LR
  subgraph Cloudflare
    W[Astro Worker (SSR)\n@astrojs/cloudflare adapter]
    D1[(D1\nEmDash content DB)]
    R2[(R2\nmedia/assets)]
    CRON[Cron Trigger\nscheduled publish/maintenance]
  end
  ED[EmDash CMS runtime\nadmin UI (React) + content API] --> W
  ED <--> D1
  ED <--> R2
  CRON --> W
  W --> U[Public users\nHTML/RSS/sitemap/md/txt/json]
  EDIT[Editors/Admins] --> ED
```

### Content flow

EmDash (authoring/publish state/PT/blocks/media refs) -> D1/R2 -> Astro server routes/templates render via live collection/content-repository abstraction -> public responses. Astro owns routing, templates, design system, SEO/schema rendering, redirects, content negotiation behavior.

### Cloudflare topology / responsibilities

- **Worker:** serves SSR Astro app + EmDash runtime endpoints; enforces published-only public reads.
- **D1:** EmDash structured content, relations, settings, menus, redirects, taxonomy records (per EmDash model).
- **R2:** media objects; URLs referenced by content.
- **Cron:** scheduled publishing/maintenance jobs (explicitly required).
- **Bindings/secrets (names TBD per selected adapter/EmDash docs):** D1 binding, R2 binding, EmDash encryption key (backup), auth secrets; staging/prod isolated.

### Staging vs production

| Concern                                                                                                            | Staging                  | Production           |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------ | -------------------- |
| Worker                                                                                                             | dedicated                | dedicated            |
| D1                                                                                                                 | dedicated, non-prod data | dedicated, prod only |
| R2                                                                                                                 | dedicated                | dedicated            |
| Secrets/keys                                                                                                       | staging-only             | prod-only            |
| Content                                                                                                            | test/migrated sample     | live                 |
| Rule: never point staging at prod D1/R2; never reuse encryption keys across envs without documented rotation plan. |

### Runtime/caching strategy

- Public published GET routes: cacheable (CDN/Cache API) with explicit invalidation on publish/update.
- Draft/preview/editor/authenticated responses: `no-store`/bypass cache.
- Search index/feed/sitemap/md/txt: cache with revalidation/invalidation on content change.
- Middleware/content negotiation must not leak drafts; negotiation applies to published content only.

### Security boundaries

- Admin behind EmDash auth; role separation admin/editor.
- Public queries filter `published` only; preview requires explicit authorized token/session.
- Secrets in Worker secrets; encryption key backed up offline.
- No public dependency on admin session.

### Route/rendering strategy (target)

- Keep existing public URLs/locales. Move from `getStaticPaths`-only SSG to SSR (or hybrid where safe) so content comes from EmDash.
- Preserve endpoints: `/feed.rss`, `/sitemap-index.xml`, `/sitemap-0.xml` (expand to full), `/api/search-index`, `/[lang]/blog/[slug].md|.txt`, author md/txt, locale routes.
- Content-repository abstraction: replace direct `getCollection/getEntry` usage behind a service interface to minimize route churn.

## Compatibility (verified, no install)

- Astro repo: `7.5.2` (`package.json`). Node: `>=24` (`package.json`, `.nvmrc` 24).
- EmDash: `emdash@1.8.0` (npm). Peer deps: `astro>=6.0.0-beta.0`, `react>=18`, `react-dom>=18`, `@astrojs/react>=5.0.0-beta.0`.
- Cloudflare integration: `@emdash-cms/cloudflare@1.8.0`, `@astrojs/cloudflare@15.0.0` (peer `astro:^7.5.0`), `@astrojs/react@7.1.10`, `cf@^1.1.0` (v15 path).
- Required config/files (Stage 1): `astro.config.mjs` (output server + cloudflare adapter + react + emdash), `src/live.config.ts` (`defineLiveCollection`/`emdashLoader`), `src/worker.ts` exports (`EmDashWorker`/`EmDashRoom`/`EmDashRoomSite`/`PluginBridge`), `cloudflare.config.ts` (v15) or `wrangler.jsonc` (v14), D1/R2 bindings, `EMDASH_ENCRYPTION_KEY`.
- CF runtime features (per docs): `nodejs_compat`, D1, R2, Cron Triggers, Durable Object `EmDashRoom` for co-editing; optional Worker Loader for sandboxed plugins.
- Unresolved: Astro 7.5.2 vs `@astrojs/cloudflare@15` narrow peer (`^7.5.0`) runtime validation; v14/v15 config-path choice; Worker runtime behavior for search/markdown endpoints; redirects/settings runtime APIs not fully verified from docs.

## Static-to-server rendering compatibility analysis

| Current assumption                                                                               | Impact under Workers SSR                 | Proposed solution                                                                                                                                                |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `output:'static'` + many `getStaticPaths()`                                                      | static-only build                        | switch to server output + adapter; convert pages to runtime data fetch; keep route shapes                                                                        |
| `dist/` post-build scripts (markdown/compress/sitemap post-process)                              | no dist mutation in Worker runtime       | move markdown to on-demand endpoints (already exist for posts) or build-step compatible worker deploy; compression via CDN/Worker; sitemap generated dynamically |
| `scripts/generate-markdown.ts` injects `<link rel=alternate type=text/markdown>` into built HTML | no post-build HTML rewrite               | render link in layout/head at request time                                                                                                                       |
| Hand-rolled sitemap only lists home+blog indexes                                                 | incomplete SEO today                     | implement full dynamic sitemap from CMS content/locales/taxonomies                                                                                               |
| `/api/search-index` uses collections at build/runtime                                            | must query CMS                           | SSR endpoint querying EmDash published posts; cache/invalidate                                                                                                   |
| Markdown negotiation in middleware fetches next() HTML then converts                             | works in SSR but costly; depends on HTML | keep for non-post pages if needed, prefer native md endpoints for posts; ensure cache key varies by Accept                                                       |
| RSS uses `BlogService.getAllPosts()`                                                             | static-friendly now                      | runtime query published posts                                                                                                                                    |
| `post.body` raw markdown in md endpoints                                                         | PT has no raw markdown body              | generate markdown from Portable Text or store canonical markdown export; define in Stage 1                                                                       |
| Node APIs in scripts/middleware (jsdom/turndown/fs)                                              | Workers runtime constraints              | keep heavy transforms out of hot path; use Workers-compatible libs or precompute                                                                                 |

## Deployment discrepancy (evidence)

- `.github/workflows/static.yml` deploys `./dist` to **GitHub Pages** (`actions/deploy-pages`).
- README badges/links mention Cloudflare Pages/Netlify/Vercel (`astro-batavia.pages.dev` appears in code/rss defaults).
- Actual production owner/DNS: **external verification required**. Do not assume GH Pages or Cloudflare Pages is live.
