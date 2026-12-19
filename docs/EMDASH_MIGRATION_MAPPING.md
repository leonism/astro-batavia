# EmDash Migration Mapping

## Actual source inventory (counted)

| Source                                    |                             Count | Notes                                                                          |
| ----------------------------------------- | --------------------------------: | ------------------------------------------------------------------------------ |
| `src/content/blog/en`                     |                                22 | 1 `.md`, 21 `.mdx`                                                             |
| `src/content/blog/es`                     |                                22 | 1 `.md`, 21 `.mdx`                                                             |
| `src/content/blog/ja`                     |                                22 | 1 `.md`, 21 `.mdx`                                                             |
| `src/content/authors`                     |                                23 | `.md` profiles                                                                 |
| Static editorial page families (en/es/ja) | 7 families x 3 locales = 21 files | about, services, contact, privacy, terms, cookies, home (`[lang]/index.astro`) |
| API routes                                |                                 1 | `api/search-index.ts`                                                          |
| Feed/sitemap routes                       |                                 3 | `feed.rss.ts`, `sitemap-index.xml.ts`, `sitemap-0.xml.ts`                      |
| Markdown/text endpoints                   |                     4 route files | post md/txt, author md/txt                                                     |

Representative post fixture candidates (real files): `blockchain-beyond-cryptocurrency.mdx` (standard), `5g-technology-impact.mdx` (structured/media), `survival-of-the-fittest-a-2026-tech-stack-guide-to-seo-ga4-gtm-gsc.md` (Markdown + dense metadata/long-form). Verify final selection during Stage 1 by complexity.

## Blog frontmatter -> EmDash mapping

| Current field                                                 | EmDash target                                | Notes                                                 |
| ------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------- |
| title                                                         | posts.title                                  |                                                       |
| description                                                   | posts.description                            |                                                       |
| categories[]                                                  | posts.categories (taxonomy refs)             | normalize slugs/labels per locale                     |
| keywords[]                                                    | posts.keywords                               |                                                       |
| author (string)                                               | posts.author (author ref)                    | resolve by slugified name; manual map where ambiguous |
| authorImage/authorURL                                         | author record/media (not duplicated on post) | denormalized today; normalize                         |
| pubDate                                                       | publishedAt/built-in publish date            |                                                       |
| editDate                                                      | updatedAt                                    |                                                       |
| heroImage                                                     | heroImage media ref                          | import media to R2                                    |
| heroImageAlt                                                  | heroImageAlt                                 |                                                       |
| tags[]                                                        | posts.tags (taxonomy refs)                   | keep tag-mappings legacy behavior                     |
| draft                                                         | workflow status                              | `true` never public                                   |
| comment                                                       | posts.comment (custom)                       | drop if unused (verify)                               |
| robots                                                        | posts.robots/SEO                             |                                                       |
| canonicalURL                                                  | posts.canonicalURL/SEO                       |                                                       |
| readingTime                                                   | derived                                      | recompute                                             |
| faqs[]                                                        | FAQ blocks/field                             | maps to JSON-LD                                       |
| review                                                        | review object                                | maps to schema                                        |
| license/acquireLicensePage/creditText/copyrightNotice/creator | custom fields                                |                                                       |
| body (md/mdx)                                                 | Portable Text body + custom blocks           | conversion required                                   |

## Author mapping

| Current (authors/*.md) | EmDash target   |
| ---------------------- | --------------- |
| name                   | name            |
| bio                    | bio (PT/text)   |
| avatar                 | avatar media    |
| role                   | role            |
| social.*               | social object   |
| sameAs[]               | sameAs[]        |
| filename slug          | author slug/ref |

All 23 authors must map; post author strings must resolve to these refs (audit unmatched names).

## Static page mapping

| Page family                  | Current source                                                             | CMS target                                                                                  | App-owned                                              |
| ---------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Home                         | `[lang]/index.astro` + Hero/Features/FeaturedStories/Newsletter components | `pages` entry (template=home) + blocks (hero, featureGrid, featuredPosts, newsletterSignup) | layout, component rendering, featured-post query logic |
| About                        | `en/es/ja/about.astro` (hard-coded)                                        | page blocks: hero, richText/statsGrid, values featureGrid, teamGrid, CTA                    | styling/components                                     |
| Services                     | `services.astro` (hard-coded)                                              | hero, servicesGrid, process steps, CTA                                                      | styling/components                                     |
| Contact                      | `contact.astro` (hard-coded)                                               | hero, contactForm config/copy, FAQ, CTA                                                     | form delivery/validation/backend                       |
| Privacy/Terms/Cookies        | legal `.astro` (hard-coded)                                                | richText/legal body blocks + metadata                                                       | layout                                                 |
| 404/search/blog index shells | route templates                                                            | mostly app-owned; index copy optionally CMS                                                 | routing/render logic                                   |

## Global content mapping

| Current                                      | Target                                               |
| -------------------------------------------- | ---------------------------------------------------- |
| `src/consts.ts` SITE_* / LOCALES             | site settings (global) + locale config (code/config) |
| header/footer nav hard-coded in components   | menus (primary/footer) per locale                    |
| social/contact defaults                      | site settings                                        |
| tag mappings (`src/i18n/tag-mappings.ts`)    | taxonomy localized slugs + redirect/alias map        |
| redirects (`public/_redirects`)              | EmDash/Worker redirects                              |
| OG default image (`public/og-image.svg` etc) | site settings/media                                  |

## Route mapping (preserve)

| Current URL pattern                    | Source                                          | Target                  |
| -------------------------------------- | ----------------------------------------------- | ----------------------- |
| `/`, `/en/` redirect behavior          | index/middleware                                | preserve                |
| `/{lang}/`                             | `[lang]/index.astro`                            | page template home      |
| `/{lang}/about                         | services                                        | contact                 | privacy | terms | cookies` | static pages | pages collection |
| `/{lang}/blog`                         | blog index page 1 in `[slug].astro` route logic | blog listing            |
| `/{lang}/blog/{page}`                  | `[slug].astro`                                  | pagination              |
| `/{lang}/blog/{slug}`                  | `[slug].astro`                                  | post detail             |
| `/{lang}/blog/{slug}.md`               | `[slug].md.ts`                                  | md endpoint (generated) |
| `/{lang}/blog/{slug}.txt`              | `[slug].txt.ts`                                 | txt endpoint            |
| `/{lang}/blog/tags...`                 | tags pages                                      | taxonomy archive        |
| `/{lang}/blog/authors...`              | authors pages                                   | author archive/detail   |
| `/feed.rss`                            | feed.rss.ts                                     | RSS endpoint            |
| `/sitemap-index.xml`, `/sitemap-0.xml` | sitemap routes                                  | full sitemap            |
| `/api/search-index`                    | api                                             | search index endpoint   |

## Media mapping

- Remote hero images (Pexels/URLs in frontmatter) and local assets: inventory all refs; decide keep-remote vs import to R2 (prefer R2 for owned media, keep remote only if policy allows). Preserve alt/credit/license.
- Local `/public` images referenced by pages/components remain app assets unless editorially managed.

## Metadata/SEO mapping

Preserve: canonical, hreflang, OG/Twitter, JSON-LD (Article/Breadcrumb/FAQ/Review as applicable), robots, licensing/credit. `SEOService`/`SchemaService` remain rendering-side, fed by CMS data.

## MDX/Portable Text compatibility matrix

| Feature                                         | Support                       | Action                                                        |
| ----------------------------------------------- | ----------------------------- | ------------------------------------------------------------- |
| Standard markdown (p/h/lists/links/inline code) | native PT/markdown-equivalent | direct convert                                                |
| GFM code fences                                 | PT/custom code block          | convert; verify highlighting                                  |
| Tables                                          | custom/limited                | custom block or serialized table block; manual review         |
| Images in body                                  | media block                   | convert refs + alt                                            |
| Raw HTML/MDX imports/components                 | unsupported natively          | inventory; build custom blocks or rewrite to supported blocks |
| FAQ/review frontmatter                          | structured fields/blocks      | map to fields                                                 |

## Feature compatibility (current -> target)

| Capability                            | Current impl                          | Target                                     | Test                   |
| ------------------------------------- | ------------------------------------- | ------------------------------------------ | ---------------------- |
| Blog list/detail                      | BlogService + `[slug].astro`          | CMS query + same routes                    | route/HTML parity      |
| Authors/tags archives                 | authors/tags pages + BlogService      | taxonomy/author queries                    | counts/pages/links     |
| Related/prev-next                     | BlogService helpers                   | same logic over CMS data                   | deterministic tests    |
| Featured home posts                   | BlogService.getLatestPosts            | CMS query                                  | home shows 3           |
| Search                                | `/api/search-index` + features/search | CMS-backed index endpoint                  | query results/locale   |
| RSS                                   | feed.rss.ts                           | CMS-backed feed                            | XML valid/items        |
| Sitemap                               | hand-rolled partial + post-build      | full dynamic sitemap                       | all URLs present       |
| Canonical/hreflang/OG/Twitter/JSON-LD | SEOService/SchemaService/layouts      | same, data from CMS                        | meta/schema snapshot   |
| Markdown negotiation                  | middleware Turndown                   | keep/limit to published; or endpoint-first | Accept header response |
| .md/.txt endpoints                    | route files use post.body             | PT->md/text serializer                     | body parity            |
| Redirects/404                         | middleware + static pages             | Worker/redirect rules + 404                | status/target          |

## Unsupported/manual review

- Any MDX component/import usage (none detected by heuristic, but verify).
- Posts whose author string doesn't match author slug.
- Translation equivalence (no filename auto-link).
- Remote hero image licensing/import decision.
- Hand-rolled sitemap currently incomplete — must be fixed in Stage 5 (functional gap, not migration-caused).
