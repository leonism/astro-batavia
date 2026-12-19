# EmDash Content Model (Proposed)

Based on source audit (`src/content.config.ts`, blog/authors content, page components/routes). Field names are proposed; map to EmDash built-ins first during Stage 1.

## A. Posts (`posts`, routeable)

Body: **Portable Text** (`body`). Use EmDash built-ins for id/slug/locale/publish state/timestamps where available; custom fields for domain metadata.

| Field                                                         | Type                     |             Built-in? | Notes / source                                               |
| ------------------------------------------------------------- | ------------------------ | --------------------: | ------------------------------------------------------------ |
| title                                                         | string                   | likely built-in/title | required                                                     |
| slug                                                          | slug                     |              built-in | preserve existing slug segment                               |
| locale                                                        | locale                   |              built-in | en/es/ja                                                     |
| translationGroup                                              | reference/group id       |      built-in/feature | verify per EmDash locale model; do not auto-link by filename |
| status/publishedAt                                            | workflow/datetime        |              built-in | map `draft` + `pubDate`                                      |
| description                                                   | text                     |                custom | SEO/meta                                                     |
| categories                                                    | taxonomy refs            |              taxonomy | from `categories[]`                                          |
| tags                                                          | taxonomy refs            |              taxonomy | from `tags[]`                                                |
| keywords                                                      | string[]                 |                custom | optional                                                     |
| author                                                        | reference(`authors`)     |            custom ref | replace string name matching                                 |
| heroImage                                                     | media/image              |          custom/media | URL today -> R2 media ref                                    |
| heroImageAlt                                                  | string                   |                custom |                                                              |
| updatedAt                                                     | datetime                 |       built-in/custom | from `editDate`                                              |
| comment                                                       | boolean                  |                custom | only if still used                                           |
| robots                                                        | string                   |            custom/SEO |                                                              |
| canonicalURL                                                  | url/string               |            custom/SEO |                                                              |
| readingTime                                                   | number/string derived    |               derived | compute at render/import; don't trust manual                 |
| faqs                                                          | array[{question,answer}] |          block/custom | feeds FAQ JSON-LD                                            |
| review                                                        | object                   |                custom | feeds review schema                                          |
| license/acquireLicensePage/creditText/copyrightNotice/creator | strings/url              |                custom | legal/media metadata                                         |

## B. Authors (`authors`)

| Field                                  | Type         | Notes                     |
| -------------------------------------- | ------------ | ------------------------- |
| name                                   | string       | display name              |
| slug/id                                | slug         | stable ref key            |
| bio                                    | text/PT      | currently markdown string |
| avatar                                 | media/url    |                           |
| role                                   | string       |                           |
| social.twitter/github/linkedin/website | urls/strings |                           |
| sameAs                                 | url[]        |                           |

Relationship: `posts.author -> authors` (required once mapped). Distinguish public author from CMS user.

## C. Pages (`pages`, routeable)

For home/about/services/contact/privacy/terms/cookies + future editorial pages.

| Field                               | Type             | Notes                                     |
| ----------------------------------- | ---------------- | ----------------------------------------- |
| title                               | string           |                                           |
| slug                                | slug (built-in)  | `/about` etc per locale routing           |
| locale/translationGroup             | built-in/feature |                                           |
| template/pageType                   | enum             | home/about/services/contact/legal/generic |
| description/seoTitle/seoDescription | strings          |                                           |
| canonicalURL/robots/socialImage     | SEO/media        |                                           |
| body                                | Portable Text    | editorial prose                           |
| sections                            | blocks[]         | ordered page composition                  |

### Page block catalogue (reusable, design-preserving)

All blocks map to existing Astro components/tokens; no arbitrary styling.

| Block            | Fields (PT where noted)                                  | Maps to                                         |
| ---------------- | -------------------------------------------------------- | ----------------------------------------------- |
| hero             | eyebrow/title(PT)/lead(PT)/primaryCta/secondaryCta/image | HeroSection/hero patterns                       |
| richText         | body(PT)                                                 | legal/content prose                             |
| featureGrid      | heading(PT)/items[title,body(PT),iconKey]                | FeaturesSection                                 |
| servicesGrid     | heading(PT)/services[title,body(PT),iconKey,bullets[]]   | Services grid                                   |
| teamGrid         | heading(PT)/members[ref author or name,role,image,body]  | About team                                      |
| statsGrid        | items[label,value]                                       | About stats                                     |
| cta              | heading(PT)/body(PT)/buttonLabel/href                    | CTA sections                                    |
| faq              | items[question,answer(PT)]                               | FAQ block/JSON-LD                               |
| newsletterSignup | heading(PT)/body(PT)/formKey                             | NewsletterSection (form action stays app-owned) |
| featuredPosts    | heading(PT)/count/mode(latest/manual refs)               | FeaturedStoriesSection                          |
| contactForm      | heading(PT)/body(PT)/recipientKey/subjects[]             | Contact form (delivery app-owned)               |

### Block field specs (validated against existing pages/components)

Evidence: inspected `src/pages/[lang]/index.astro`, `src/pages/en/about.astro`, `src/pages/en/services.astro`, `src/pages/en/contact.astro`, `src/pages/en/privacy.astro`, `src/components/sections/HeroSection.astro`, `FeaturesSection.astro`, `NewsletterSection.astro`.

| Block              | Fields (type, req?)                                                                                                                             | Repeated/nested                                          | PT fields            | Media                          | CTA                   | Locale behavior                       | Existing Astro component(s)                       | Rendering                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------- | ------------------------------ | --------------------- | ------------------------------------- | ------------------------------------------------- | --------------------------------------------------------- |
| `hero`             | `eyebrow(string,opt)`, `title(string,req)`, `lead(text/PT,req)`, `primaryCta(cta,opt)`, `secondaryCta(cta,opt)`, `backgroundVariant(enum,opt)`  | `cta` object `{label,href,style,external}`               | lead (or title rich) | optional image/icon            | yes (1-2)             | per-locale entry/fields               | `HeroSection.astro`, page hero sections           | hero heading + lead + CTA buttons; preserve gradient/grid |
| `richText`         | `heading(string,opt)`, `body(PT,req)`                                                                                                           | PT blocks                                                | body                 | inline media blocks            | optional link in PT   | per-locale                            | legal/about prose sections                        | prose container                                           |
| `featureGrid`      | `heading(string,req)`, `subheading(text,opt)`, `items(featureItem[],req)`                                                                       | items[]; `featureItem{title,body,text/iconKey,link,opt}` | body optional        | icon key (enum) not free image | optional per item     | per-locale                            | `FeaturesSection.astro`, `FeaturedCard.astro`     | 3-col card grid                                           |
| `servicesGrid`     | `heading(string,opt)`, `subheading(text,opt)`, `items(serviceItem[],req)`                                                                       | items[]; `serviceItem{title,body,iconKey,bullets[]}`     | body                 | icon key                       | item CTA link         | per-locale                            | services page cards                               | 2-col service cards with bullets                          |
| `teamGrid`         | `heading(string,req)`, `members(member[],req)`                                                                                                  | members[]; `member{authorRef,opt,name,role,bio,image}`   | bio optional         | avatar/image                   | optional social links | per-locale labels; author refs shared | about team section                                | profile cards                                             |
| `statsGrid`        | `items(stat[],req)`                                                                                                                             | `stat{label,value}`                                      | no                   | no                             | no                    | per-locale labels                     | about stats                                       | numeric/stat cards                                        |
| `cta`              | `heading(string,req)`, `body(text/PT,opt)`, `primaryCta(cta,req)`, `secondaryCta(cta,opt)`                                                      | cta objects                                              | body optional        | no                             | yes                   | per-locale                            | about/services/contact CTA sections               | centered CTA band                                         |
| `faq`              | `heading(string,opt)`, `items(faqItem[],req)`                                                                                                   | `faqItem{question,answer PT}`                            | answer               | no                             | no                    | per-locale                            | FAQ sections / JSON-LD source                     | accordion/list + FAQ schema                               |
| `newsletterSignup` | `heading(string,req)`, `body(text,opt)`, `emailPlaceholder(string,opt)`, `buttonText(string,req)`, `privacyNote(text,opt)`, `formKey(enum,req)` | none                                                     | no (plain text)      | no                             | submit                | per-locale                            | `NewsletterSection.astro`, `NewsletterForm.astro` | styled signup form; backend/form action app-owned         |
| `featuredPosts`    | `heading(string,req)`, `subheading(text,opt)`, `mode(enum:latest/manual,req)`, `count(number,opt,default 3)`, `posts(ref[],opt)`                | posts refs when manual                                   | no                   | from post hero                 | link to blog          | locale-filtered query                 | `FeaturedStoriesSection.astro`                    | latest/manual post cards                                  |
| `contactForm`      | `heading(string,req)`, `body(text,opt)`, `recipientKey(enum,req)`, `subjects(string[],opt)`                                                     | subjects[]                                               | no                   | no                             | submit                | per-locale labels                     | contact page form                                 | form UI; delivery/anti-spam app-owned                     |

Validation: covers all current hard-coded section patterns (hero, cards/grid, CTA, FAQ, newsletter, contact, legal prose). No free-form CSS/layout controls.

## D. Global content requirements and EmDash capability assessment

| Need                                        | EmDash feature (evidence)                                                                                                            | Config / use                                                                                                                                            | Locale                                                                          | Astro query                                                                                                   | Limitations / gaps                                                                                                                                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary/footer navigation                   | Menus (documented)                                                                                                                   | Admin > Menus: create menu by stable `name` (`primary`,`footer`), add content/taxonomy/listing/custom/heading items, reorder/nest; CSS classes per item | Per-locale menu versions; keep same name across locales                         | `getMenu('primary', { locale: Astro.currentLocale })`; render links with locale prefix for root-relative URLs | Anonymous implicit calls use default locale; menu widget renderer currently calls without locale (verify in Stage 1)                                                                                       |
| Categories/tags                             | Taxonomies/terms (documented)                                                                                                        | Define taxonomy and terms in admin; assign to entries                                                                                                   | Per-locale term definitions/labels; term assignments linked across translations | `getTaxonomyTerms()`, `getEntryTerms()` with locale                                                           | Locale mismatches need repair procedure; verify localized slug behavior for tag archives                                                                                                                   |
| Redirects                                   | Redirects admin area exists (evidence: EmDash 1.4 blog lists `redirects` as hideable admin area; 1.8 changelog references redirects) | Admin UI area present; exact schema/API not fully documented in fetched pages                                                                           | Unknown (verify)                                                                | Unknown runtime query API (verify)                                                                            | **Not fully verified from docs page** (redirects guide URL unavailable). Do not assume built-in runtime redirect injection matches our needs; Stage 1 must verify or implement Worker-level redirect map   |
| Site settings (name/desc/social/OG/contact) | Settings/admin exists (general)                                                                                                      | Likely admin settings; exact fields/API not fully verified in fetched docs                                                                              | Unknown                                                                         | Verify `siteUrl`/settings query API                                                                           | **Evidence gap:** do not treat as fully modeled built-in singleton until verified. If insufficient, implement explicit `siteSettings` collection (custom, clearly marked) with one entry per locale/global |
| Newsletter/signup copy                      | No dedicated built-in feature evidenced                                                                                              | Model as page blocks/fields                                                                                                                             | per-locale                                                                      | page/block query                                                                                              | Form delivery remains app-owned                                                                                                                                                                            |

Status legend (explicit): **Documented/native capability** = verified in official docs/release notes; **Custom implementation required** = app/Worker/collection work needed; **Not yet verified** = docs/API evidence incomplete; **Stage 1 proof-of-concept requirement** = must be validated before migration.

Rule: where native EmDash feature is unverified, mark as "custom collection/config (not built-in)" in Stage 1 decision log. Do not present redirects or site settings as fully verified native functionality.

## E. Portable Text / custom blocks (article body)

| Content type                                |     PT native | Custom block | Renderer                               | Complexity | Fidelity |      Manual review |
| ------------------------------------------- | ------------: | -----------: | -------------------------------------- | ---------: | -------: | -----------------: |
| Paragraphs/headings/bold/italic/lists/links |           yes |           no | PT renderer                            |        low |     high |                 no |
| Images + alt/caption/credit                 |   media block |        maybe | Astro image component                  |        med |     high |         spot check |
| Code blocks/lang                            | usually block |        maybe | existing code-block styling/Shiki path |        med | med/high | yes (highlighting) |
| Tables                                      |        varies |       likely | table renderer                         |        med |      med |                yes |
| Blockquote                                  |           yes |           no | PT renderer                            |        low |     high |                 no |
| Embeds/video                                |            no |          yes | embed component                        |        med |      med |                yes |
| Callouts                                    |            no |          yes | callout component                      |    low/med |     high |                 no |
| FAQ                                         | no/structured |          yes | FAQ + JSON-LD                          |        med |     high |                yes |
| Custom MDX components                       |            no |          yes | mapped Astro components                |       high |   varies |                yes |
| Inline HTML/shortcodes                      |            no | case-by-case | sanitize/convert                       |       high |     risk |                yes |

Audit note: full inventory completed for all 66 blog files (63 `.mdx` + 3 `.md`); no imports/JSX/raw HTML/tables/body images found; fenced code found in 2 slugs (6 locale files). Portable Text conversion, code-block rendering, and any future/unsupported MDX constructs still require Stage 1 validation; unsupported constructs must be inventoried, not dropped.

## Localization strategy

- Default locale: `en` (confirm product decision; currently routes include `/en`).
- Locale-prefixed routes preserved (`/en/...`, `/es/...`, `/ja/...`); root redirect behavior preserved.
- Translation groups link verified equivalents only; independent entries allowed.
- Per-locale slugs supported but preserve current slugs by default.
- Per-locale publish status allowed; missing translation -> no fabricated page; fallback behavior documented (404 or locale index) — decide in Stage 1.
- Locale-specific menus/taxonomy labels; canonical + hreflang from translation group.
