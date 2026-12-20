# EmDash Stage 3D-1 — Portable Text Code-Block Compatibility (Offline)

Date: 2026-12-20
Branch: `codex/emdash-stage-3d1-portable-text`  
Base: `origin/dev` (`621831f`)

## Scope

Offline only. No EmDash imports/writes, no D1/R2 writes, no uploads, no deploy/DNS/secrets, no production route/config changes. No source content modified.

## Affected blocked documents (before)

6 docs blocked by `unverified-pt-code-block` (3 locales x 2 slugs):

- `src/content/blog/en/machine-learning-beginners-guide.mdx` (`python`)
- `src/content/blog/es/machine-learning-beginners-guide.mdx` (`python`)
- `src/content/blog/ja/machine-learning-beginners-guide.mdx` (`python`)
- `src/content/blog/en/survival-of-the-fittest-a-2026-tech-stack-guide-to-seo-ga4-gtm-gsc.md` (`bash`)
- `src/content/blog/es/survival-of-the-fittest-a-2026-tech-stack-guide-to-seo-ga4-gtm-gsc.md` (`nix`, `bash`)
- `src/content/blog/ja/survival-of-the-fittest-a-2026-tech-stack-guide-to-seo-ga4-gtm-gsc.md` (`nix`, `bash`)

Fences present: python/js-lessons? (actual: python), bash, nix. No fence meta. No empty/unknown-only except none.

## EmDash 1.8.0 schema/rendering evidence

Inspected local package `emdash@1.8.0`.

- **Portable-text parser/serializer (verified)** (`package/dist/portable-text-SVEtH9Wd.mjs`):
  - Parser `markdownToPortableText`: marked token `type === "code"` -> `{ _type: "code", _key, language: token.lang || void 0, code: token.text }`
  - Serializer `portableTextToMarkdown`: `block._type === "code"` -> fenced code using `` ``` + (block.language || "") `` and `block.code || ""`
  - Observed fields: `_type`, `_key`, `language?`, `code`.

- **Content/UI rendering component (verified)** (`package/src/components/Code.astro`; declared in `package/dist/ui.d.mts` as `Code` Portable Text block component):
  - Accepts node `{ _type: "code"; _key; code; language?; filename? }`
  - Renders `<pre><code>` with optional `language-${language}` class, optional filename header, `aria-label`.
  - Returns `null` when `node.code` missing.

- **Admin/editor block-editor UI rendering**: not separately verified from minified admin bundle in this pass (no explicit admin CodeBlock component source found in inspected dist). Parser/serializer + content component support is verified.

Conclusion: fenced code block maps to EmDash native Portable Text code block (`_type:'code'`) with verified parser/serializer/content-render support in 1.8.0. Conversion limited to verified fields (`code`, optional `language`). `meta`/filename/highlight not verified as source-mappable; `meta` remains blocked.

## Conversion decision

- Markdown/MDX fenced `code` AST node -> verified PT node:
  - `_type: "code"`
  - `_key`: deterministic migration key
  - `language`: copied only when present/non-empty
  - `code`: copied exactly as mdast `value` (no trimming/rewrite)
- Not supported / remains blocked (explicit diagnostic):
  - code fence `meta` present (`unsupported-code-block-meta`, error) - meta not representable in verified schema; original code preserved in intermediate node, no silent loss.
  - non-string code value (`unsupported-code-block`, error).

No custom schema invented. No code executed/interpreted.

## Tests added/updated

`src/migration/migration.test.ts`:

- updated existing code-fence test to expect verified EmDash code PT (not intermediate/blocked)
- added conversion coverage: js, typescript, json, html, css, missing language, unknown language, multiline/special chars, empty code block; asserts exact code/language preservation and no diagnostics
- added meta-fence blocked case (diagnostic + intermediate preserved code, no silent discard)
- updated real-repo inventory assertion to require no `unverified-pt-code-block` diagnostics (stale assumption removed)

`src/migration/import/import.test.ts`:

- updated stale blocked-count expectations after verified conversion (6 former blocked docs now eligible)

## Validation (Node v24.14.1 / npm 11.21.3)

- `npm ci` PASS
- `npx tsc --noEmit` PASS
- `npx vitest run src/migration/` PASS (2 files, 42 tests)
- `npm run emdash:migrate:dry-run` PASS (exit 0)
- `npm run emdash:import-plan:dry-run -- --root . --out .emdash/import-plan-dry-run` PASS
- `git diff --check` PASS

## Before / after

| Metric | Before (Stage 3C baseline) | After (Stage 3D-1) |
|---|---:|---:|
| Stage 3A discovered | 89 | 89 |
| Stage 3A valid / invalid | 83 / 6 | 89 / 0 |
| Stage 3A converted / blocked | 83 / 6 | 89 / 0 |
| Stage 3A unsupported constructs | 9 | 0 |
| Stage 3A conversion errors | 9 | 0 |
| `unverified-pt-code-block` diagnostics | 6 (blocking) | 0 |
| Stage 3B eligible / excluded | 83 / 6 | 89 / 0 |
| Stage 3B postsEligible | 60 | 66 |
| Stage 3B authorsEligible | 23 | 23 |
| Stage 3B unresolved fields | 814 | 888 |
| Stage 3B translationCandidatesUnverified | 22 | 22 |
| Stage 3B/3C import-ready | 0 | 0 |

Unresolved fields increased because 6 previously blocked posts are now eligible and carry normal unresolved field-mapping diagnostics (author/media/taxonomy/slug/date/unknown frontmatter). No diagnostics suppressed.

## Remaining blockers

- 888 unresolved field-mapping diagnostics still unresolved (bylines/media IDs/taxonomy term slugs/slug-route confirmation/date semantics/unknown frontmatter). Import-ready remains 0.
- 22 translation candidates unlinked (no auto-linking).
- Code fence meta not supported by verified EmDash schema (none in repo now; would block with explicit diagnostic).
- No remote EmDash import/write performed.
