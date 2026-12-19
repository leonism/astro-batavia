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

## Complete blog MDX/Markdown inventory (all 66)

Scan method: full frontmatter/body scan over `src/content/blog/*/*.{md,mdx}` (imports, JSX components, raw HTML tags, curly expressions, code fences, pipe tables, markdown images). No heuristic sampling.

| Locale | File                                                                    | Ext  | Detected constructs          | Classification                                         |
| ------ | ----------------------------------------------------------------------- | ---- | ---------------------------- | ------------------------------------------------------ |
| en     | `5g-technology-impact.mdx`                                              | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `augmented-reality-business.mdx`                                        | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `blockchain-beyond-cryptocurrency.mdx`                                  | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `cloud-computing-evolution.mdx`                                         | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `computer-vision-applications.mdx`                                      | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `cybersecurity-best-practices.mdx`                                      | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `data-science-python.mdx`                                               | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `devops-automation-strategies.mdx`                                      | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `edge-computing-revolution.mdx`                                         | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `future-of-artificial-intelligence.mdx`                                 | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `green-technology-sustainability.mdx`                                   | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `iot-smart-cities.mdx`                                                  | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `low-code-development-platforms.mdx`                                    | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `machine-learning-beginners-guide.mdx`                                  | .mdx | code-fence-curly; code-fence | native PT: headings/paragraphs/lists/links/inline text | code block: PT/custom code block (conversion) |
| en     | `microservices-architecture.mdx`                                        | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `mobile-app-development-flutter.mdx`                                    | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `natural-language-processing.mdx`                                       | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `quantum-computing-basics.mdx`                                          | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `robotic-process-automation.mdx`                                        | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `survival-of-the-fittest-a-2026-tech-stack-guide-to-seo-ga4-gtm-gsc.md` | .md  | code-fence                   | native PT: headings/paragraphs/lists/links/inline text | code block: PT/custom code block (conversion) |
| en     | `virtual-reality-applications.mdx`                                      | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| en     | `web-development-trends-2024.mdx`                                       | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `5g-technology-impact.mdx`                                              | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `augmented-reality-business.mdx`                                        | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `blockchain-beyond-cryptocurrency.mdx`                                  | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `cloud-computing-evolution.mdx`                                         | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `computer-vision-applications.mdx`                                      | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `cybersecurity-best-practices.mdx`                                      | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `data-science-python.mdx`                                               | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `devops-automation-strategies.mdx`                                      | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `edge-computing-revolution.mdx`                                         | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `future-of-artificial-intelligence.mdx`                                 | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `green-technology-sustainability.mdx`                                   | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `iot-smart-cities.mdx`                                                  | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `low-code-development-platforms.mdx`                                    | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `machine-learning-beginners-guide.mdx`                                  | .mdx | code-fence-curly; code-fence | native PT: headings/paragraphs/lists/links/inline text | code block: PT/custom code block (conversion) |
| es     | `microservices-architecture.mdx`                                        | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `mobile-app-development-flutter.mdx`                                    | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `natural-language-processing.mdx`                                       | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `quantum-computing-basics.mdx`                                          | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `robotic-process-automation.mdx`                                        | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `survival-of-the-fittest-a-2026-tech-stack-guide-to-seo-ga4-gtm-gsc.md` | .md  | code-fence                   | native PT: headings/paragraphs/lists/links/inline text | code block: PT/custom code block (conversion) |
| es     | `virtual-reality-applications.mdx`                                      | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| es     | `web-development-trends-2024.mdx`                                       | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `5g-technology-impact.mdx`                                              | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `augmented-reality-business.mdx`                                        | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `blockchain-beyond-cryptocurrency.mdx`                                  | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `cloud-computing-evolution.mdx`                                         | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `computer-vision-applications.mdx`                                      | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `cybersecurity-best-practices.mdx`                                      | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `data-science-python.mdx`                                               | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `devops-automation-strategies.mdx`                                      | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `edge-computing-revolution.mdx`                                         | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `future-of-artificial-intelligence.mdx`                                 | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `green-technology-sustainability.mdx`                                   | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `iot-smart-cities.mdx`                                                  | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `low-code-development-platforms.mdx`                                    | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `machine-learning-beginners-guide.mdx`                                  | .mdx | code-fence-curly; code-fence | native PT: headings/paragraphs/lists/links/inline text | code block: PT/custom code block (conversion) |
| ja     | `microservices-architecture.mdx`                                        | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `mobile-app-development-flutter.mdx`                                    | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `natural-language-processing.mdx`                                       | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `quantum-computing-basics.mdx`                                          | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `robotic-process-automation.mdx`                                        | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `survival-of-the-fittest-a-2026-tech-stack-guide-to-seo-ga4-gtm-gsc.md` | .md  | code-fence                   | native PT: headings/paragraphs/lists/links/inline text | code block: PT/custom code block (conversion) |
| ja     | `virtual-reality-applications.mdx`                                      | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |
| ja     | `web-development-trends-2024.mdx`                                       | .mdx | standard-md                  | native PT: headings/paragraphs/lists/links/inline text |

### Inventory result

- 63 `.mdx` + 3 `.md` = 66 files.
- No `import` statements, no JSX components, no raw HTML tags, no markdown tables, no markdown body images found.
- Code fences: 4 files (`machine-learning-beginners-guide.mdx` in 3 locales + `survival-of-the-fittest-a-2026-tech-stack-guide-to-seo-ga4-gtm-gsc.md` in 3 locales = 6 locale files total contain fenced code).
- `machine-learning-beginners-guide.mdx` contains `{accuracy:.2f}` inside a Python code fence (not MDX expression); treat as code content, not JSX.
- Frontmatter contains rich metadata (FAQs/review/license/keywords/heroImage/robots/canonicalURL etc.) across posts; body is otherwise standard Markdown.

## Representative fixture analysis (actual structure)

| Fixture                                                                    | Why selected           | Actual structure (evidence)                                                                                                             | PT/block mapping                                                              | Manual review                 |
| -------------------------------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------- |
| `en/blockchain-beyond-cryptocurrency.mdx`                                  | standard article       | Frontmatter + H2/H3 headings, paragraphs, unordered lists, bold; no imports/JSX/HTML/code/tables/images in body                         | Native PT (headings, paragraphs, lists, marks)                                | low                           |
| `en/machine-learning-beginners-guide.mdx`                                  | code + structured body | Frontmatter + headings/lists + one Python fenced code block (`sklearn` example); curly braces only inside code fence                    | Native PT + code-block block/style; preserve language `python`                | medium (code fence rendering) |
| `en/survival-of-the-fittest-a-2026-tech-stack-guide-to-seo-ga4-gtm-gsc.md` | complex long-form      | Markdown file; frontmatter + many H2/H3 sections, ordered/unordered lists, links, bash fenced code blocks; no tables/images/imports/JSX | Native PT + code blocks + links/lists; metadata maps to post fields           | medium (length/link fidelity) |
| `src/pages/[lang]/index.astro` (Home)                                      | composed landing page  | HeroSection, FeaturesSection, FeaturedStoriesSection(latest 3), NewsletterSection; hard-coded copy/components                           | page template `home` + hero/featureGrid/featuredPosts/newsletterSignup blocks | medium                        |
| `src/pages/en/about.astro`                                                 | marketing sections     | Hero, mission/values/stats/team/CTA sections; hard-coded                                                                                | hero/richText/statsGrid/featureGrid/teamGrid/cta blocks                       | medium                        |
| `src/pages/en/services.astro`                                              | card/grid + CTA        | Hero, services grid cards with bullets, process/CTA sections; hard-coded                                                                | hero/servicesGrid/process/cta blocks                                          | medium                        |
| `src/pages/en/privacy.astro` (legal)                                       | legal prose            | Hero + long prose sections/lists; hard-coded date/text                                                                                  | hero + richText/legal body PT blocks                                          | low/medium                    |

## Blog frontmatter -> EmDash mapping

| Current field                                                 | EmDash target                                | Notes                                                 |
| ------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------- |
| title                                                         | posts.title                                  | required                                              |
| description                                                   | posts.description                            |                                                       |
| categories[]                                                  | posts.categories (taxonomy refs)             | normalize slugs/labels per locale                     |
| keywords[]                                                    | posts.keywords                               | optional                                              |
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

All 23 authors must map; post author strings must resolve to these refs (audit unmatched names before import).

## Static page mapping

| Page family                  | Current source                                                             | CMS target                                                                                  | App-owned                                              |
| ---------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Home                         | `[lang]/index.astro` + Hero/Features/FeaturedStories/Newsletter components | `pages` entry (template=home) + blocks (hero, featureGrid, featuredPosts, newsletterSignup) | layout, component rendering, featured-post query logic |
| About                        | `en/es/ja/about.astro` (hard-coded)                                        | page blocks: hero, richText/statsGrid, featureGrid, teamGrid, CTA                           | styling/components                                     |
| Services                     | `services.astro` (hard-coded)                                              | hero, servicesGrid, process/cta blocks                                                      | styling/components                                     |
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

## Complete route inventory (src/pages)

| Route pattern                     | Locale                 | Current source file                           | Current rendering mode                                | Data dependencies                                  | Proposed CMS dependency                 | Target rendering behaviour                | Compatibility test          |
| --------------------------------- | ---------------------- | --------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------- | --------------------------------------- | ----------------------------------------- | --------------------------- |
| /                                 | all (root redirect)    | src/pages/index.astro                         | static/prerendered                                    | none                                               | none                                    | redirect to locale home                   | GET / -> 200/redirect       |
| /404                              | global                 | src/pages/404.astro                           | static/prerendered                                    | none                                               | none                                    | keep 404 page                             | GET /404                    |
| /{lang}/                          | en,es,ja               | src/pages/[lang]/index.astro                  | SSG via getStaticPaths (en redirected; es/ja built)   | BlogService.getLatestPosts, i18n                   | posts(latest 3) + page content/settings | SSR/SSG page from CMS page+posts          | localized home renders      |
| /en/about                         | services               | contact                                       | privacy                                               | terms                                              | cookies                                 | en                                        | src/pages/en/*.astro        | static/prerendered | consts/i18n/components (hard-coded copy) | pages(collection)+site settings | CMS-driven page by locale/slug | URL+content parity |
| /es/about                         | services               | contact                                       | privacy                                               | terms                                              | cookies                                 | es                                        | src/pages/es/*.astro        | static/prerendered | consts/i18n/components (hard-coded copy) | pages(collection)+site settings | CMS-driven page by locale/slug | URL+content parity |
| /ja/about                         | services               | contact                                       | privacy                                               | terms                                              | cookies                                 | ja                                        | src/pages/ja/*.astro        | static/prerendered | consts/i18n/components (hard-coded copy) | pages(collection)+site settings | CMS-driven page by locale/slug | URL+content parity |
| /{lang}/blog/                     | en,es,ja (index.astro) | src/pages/[lang]/blog/index.astro             | SSG (getStaticPaths)                                  | BlogService.getPostsByLocale                       | posts list                              | CMS posts query + pagination              | list/count parity           |
| /{lang}/blog/{slug-or-page}       | en,es,ja               | src/pages/[lang]/blog/[slug].astro            | SSG (getStaticPaths; handles post detail and page>=2) | BlogService.getAllPosts/getPostsByLocale, render() | posts, authors refs, taxonomies         | runtime CMS query; keep slug/page routing | post/detail+pagination      |
| /{lang}/blog/{slug}.md            | en,es,ja               | src/pages/[lang]/blog/[slug].md.ts            | SSG endpoint (getStaticPaths)                         | BlogService.getAllPosts, post.body                 | posts body (PT->md serializer)          | on-demand/SSR markdown endpoint           | md body matches             |
| /{lang}/blog/{slug}.txt           | en,es,ja               | src/pages/[lang]/blog/[slug].txt.ts           | SSG endpoint (getStaticPaths)                         | BlogService.getAllPosts, post.body                 | posts body (PT->text serializer)        | on-demand/SSR text endpoint               | text body matches           |
| /{lang}/blog/authors/ and /{page} | en,es,ja               | src/pages/[lang]/blog/authors/[...page].astro | SSG paginate                                          | BlogService posts/authors                          | authors+posts counts                    | CMS authors+post counts                   | archive pages               |
| /{lang}/blog/authors/{slug}.md    | .txt                   | en,es,ja                                      | src/pages/[lang]/blog/authors/[...page].md.ts/.txt.ts | SSG endpoints                                      | BlogService/authors data                | authors/posts                             | CMS-backed author endpoints | content parity     |
| /{lang}/blog/tags/ and tag pages  | en,es,ja               | src/pages/[lang]/blog/tags/[...page].astro    | SSG paginate                                          | BlogService posts, tag-mappings                    | taxonomy tags+posts                     | CMS taxonomy/tag archives                 | tag counts/URLs             |
| /{lang}/search                    | en,es,ja               | src/pages/[lang]/search.astro                 | SSG getStaticPaths                                    | getCollection via page/search UI                   | search index/posts                      | CMS-backed search index/page              | search works per locale     |
| /api/search-index                 | n/a                    | src/pages/api/search-index.ts                 | static endpoint (GET)                                 | BlogService.getAllPosts, post.body                 | published posts index                   | SSR endpoint from CMS; cache              | JSON schema/items           |
| /feed.rss                         | n/a                    | src/pages/feed.rss.ts                         | static endpoint (GET)                                 | BlogService.getAllPosts                            | published posts                         | SSR feed from CMS; cache                  | RSS valid                   |
| /sitemap-index.xml                | n/a                    | src/pages/sitemap-index.xml.ts                | static endpoint (GET)                                 | none (hand-rolled)                                 | all public routes/content               | dynamic full sitemap index                | valid sitemap               |
| /sitemap-0.xml                    | n/a                    | src/pages/sitemap-0.xml.ts                    | static endpoint (GET)                                 | none (hand-rolled partial)                         | all public routes/content               | dynamic full urlset(s)                    | all canonical URLs present  |

Notes: `.DS_Store` in `src/pages` is a non-route artifact (should not be treated as route). `sitemap-0.xml.ts` is currently partial (home + blog indexes only) — functional gap to fix in Stage 5.

## Translation mapping (all 66 posts / 22 slugs)

Method: compared frontmatter `pubDate`, `draft`, `author`, `title` across locale files with same slug. Same filename/slug is evidence only; translation groups must be confirmed before import.

| Slug                                                                 | Locales present | pubDate/draft/author identical | Group candidate                        | Notes                                                         |
| -------------------------------------------------------------------- | --------------- | -----------------------------: | -------------------------------------- | ------------------------------------------------------------- |
| `5g-technology-impact`                                               | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `augmented-reality-business`                                         | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `blockchain-beyond-cryptocurrency`                                   | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `cloud-computing-evolution`                                          | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `computer-vision-applications`                                       | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `cybersecurity-best-practices`                                       | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `data-science-python`                                                | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `devops-automation-strategies`                                       | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `edge-computing-revolution`                                          | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `future-of-artificial-intelligence`                                  | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `green-technology-sustainability`                                    | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `iot-smart-cities`                                                   | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `low-code-development-platforms`                                     | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `machine-learning-beginners-guide`                                   | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `microservices-architecture`                                         | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `mobile-app-development-flutter`                                     | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `natural-language-processing`                                        | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `quantum-computing-basics`                                           | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `robotic-process-automation`                                         | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `survival-of-the-fittest-a-2026-tech-stack-guide-to-seo-ga4-gtm-gsc` | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `virtual-reality-applications`                                       | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |
| `web-development-trends-2024`                                        | en,es,ja        |                            yes | candidate (verify content equivalence) | same slug in all locales; titles localized; no missing locale |

- Missing translations: none by slug (22/22/22).
- Independent articles: none detected by slug; confirm by editorial review.
- Different localized slugs: none observed (same slug used).
- Different pubDate/status/author: none observed.
- Fallback/hreflang: only link hreflang for verified translation group members; missing translation -> no hreflang alternate for that locale, route returns 404 or locale listing per Stage 4 decision (documented, not guessed). Canonical points to locale-specific URL.

## MDX/Portable Text compatibility matrix

| Feature                                                     | Observed                          | Support                       | Action                           |
| ----------------------------------------------------------- | --------------------------------- | ----------------------------- | -------------------------------- |
| Standard markdown (p/h/lists/links/inline code/bold/italic) | 66/66                             | native PT/markdown-equivalent | direct convert                   |
| GFM fenced code blocks                                      | 6 locale files (2 slugs)          | PT/custom code block          | convert; preserve language       |
| Curly braces in code fence                                  | 3 locale files (`{accuracy:.2f}`) | content only                  | no MDX expression conversion     |
| Tables                                                      | 0                                 | n/a now/custom later          | support in renderer for future   |
| Body images/embeds/raw HTML                                 | 0                                 | n/a now                       | verify in Stage 3 importer       |
| JSX/imports/MDX components                                  | 0                                 | n/a now                       | fail import on unknown construct |
| Frontmatter FAQs/review/license                             | present                           | structured fields/blocks      | map to schema + JSON-LD          |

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
