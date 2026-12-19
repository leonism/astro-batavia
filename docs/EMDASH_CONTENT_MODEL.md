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

## D. Global settings / menus / taxonomies / redirects

- **Site settings (EmDash-supported):** site name, default description, social profiles, default OG image, contact details, footer copy. Locale-specific where needed.
- **Menus:** primary nav, footer nav/legal/resource groups, locale-specific variants.
- **Taxonomies:** categories, tags (localized labels/slugs; mapping table for legacy tag slugs).
- **Redirects:** managed redirects (EmDash supported) for any URL changes/cutover; preserve existing.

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

Audit note: sampled posts are `.mdx` but no custom component imports detected by heuristic; full pass required in Stage 1. Unsupported MDX must be inventoried, not dropped.

## Localization strategy

- Default locale: `en` (confirm product decision; currently routes include `/en`).
- Locale-prefixed routes preserved (`/en/...`, `/es/...`, `/ja/...`); root redirect behavior preserved.
- Translation groups link verified equivalents only; independent entries allowed.
- Per-locale slugs supported but preserve current slugs by default.
- Per-locale publish status allowed; missing translation -> no fabricated page; fallback behavior documented (404 or locale index) — decide in Stage 1.
- Locale-specific menus/taxonomy labels; canonical + hreflang from translation group.
