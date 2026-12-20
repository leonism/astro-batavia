# EmDash Stage 1 PoC

## Status

**Build + local-emulated Worker runtime + CMS/D1/R2/DO smoke: PASS on Linux CI. Stage 2 still not started.**

Stage 1 was started only after confirming PR #129 was merged into `dev`. The PoC proves dependency installation, the isolated Astro/EmDash/Cloudflare server build, default static build isolation, and Linux CI Worker-runtime behavior against local workerd/miniflare bindings (D1/R2/DO). It **did not** prove real Cloudflare deployment, real remote D1/R2, production route/config changes, content migration, Portable Text lifecycle, custom block rendering, localization runtime, or full admin UI workflows beyond API smoke.

## 1. Executive summary

- PR #129 merged into `dev` (verified via GitHub API: merged `2026-12-19T16:31:11Z`, base `dev`).
- Stage 1 branch created from latest `origin/dev` (`4a5dd36790ffeabb5e9621b35132f14a8f12f881`).
- Packages installed successfully: `emdash@1.8.0`, `@emdash-cms/cloudflare@1.8.0`, `@astrojs/cloudflare@15.0.0`, `@astrojs/react@7.1.10`, `react@18.3.1`, `react-dom@18.3.1`, `cf@1.2.0` (dev).
- Added isolated PoC wiring files: `astro.poc.config.mjs`, `cloudflare.poc.config.ts`, `src/worker.ts`, `src/poc/live.config.ts` (kept out of `src/live.config.ts` to protect the default static build), `src/poc/emdash-poc-integration.mjs`, `src/poc/pages/*`.
- The PoC server build (`npx astro build --config astro.poc.config.mjs`) **passes** on Node 24 and emits `.cloudflare/output/v1/workers/default`.
- Linux CI runtime validation workflow (`.github/workflows/emdash-stage-1-runtime.yml`, run [50579582348](https://github.com/leonism/astro-batavia/actions/runs/50579582348), branch SHA `60054fa`) **passed** on Ubuntu with Node `v24.24.0` / npm `11.21.3`: `npm ci`, default static build (445 pages), PoC server build, local Worker dev runtime, D1 init/CRUD, R2 round-trip, DO instantiation, admin endpoint, and draft/public security smoke.
- The local macOS 12.6.0 machine still cannot run workerd/miniflare; runtime proof comes from Linux CI, not this machine.
- Canonical tracked lockfile is npm `package-lock.json`; it is kept in sync with `package.json`.
- PoC `cloudflare.poc.config.ts` has **no cron trigger** (not required for Stage 1; see section 9).
- No production Cloudflare resources created/modified. No secrets committed. No existing content/routes/services removed.

## 2. Architecture implemented (PoC wiring only)

Isolated PoC config (not default):

```text
astro.poc.config.mjs (output: server, adapter: cloudflare, react + emdash integration, PoC route injection)
  -> src/worker.ts (exports EmDashWorker/EmDashRoom/EmDashRoomSite/PluginBridge)
  -> cloudflare.poc.config.ts (D1/R2/DO bindings, nodejs_compat; no cron trigger; names are PoC-local)
  -> src/poc/live.config.ts (emdashLoader live collection) [copied to src/live.config.ts only inside an isolated worktree for a PoC run]
  -> src/poc/pages/* injected as /poc and /poc/page/[slug] (server routes)
```

Existing default static app remains configured by `astro.config.mjs` (`output: static`) and unchanged.

## 3. Dependency versions and compatibility findings

| Package                |  Version | Result                                                     |
| ---------------------- | -------: | ---------------------------------------------------------- |
| Existing Astro         |    7.5.2 | unchanged                                                  |
| Node (validation)      | v24.14.1 | matches repo engine `>=24` and `.nvmrc` `24`               |
| npm (validation)       |  11.21.3 | canonical package manager / lockfile (`package-lock.json`) |
| emdash                 |    1.8.0 | installed                                                  |
| @emdash-cms/cloudflare |    1.8.0 | installed                                                  |
| @astrojs/cloudflare    |   15.0.0 | installed; peer `astro:^7.5.0` matches repo                |
| @astrojs/react         |   7.1.10 | installed                                                  |
| react/react-dom        |   18.3.1 | installed                                                  |
| cf (CLI)               |    1.2.0 | installed (dev)                                            |

Findings:

- `npm install` succeeded (peer warnings for unrelated TS-eslint vs TS 7.x already present in repo ecosystem).
- The PoC server build succeeds (Astro + Cloudflare adapter + EmDash integration) without launching workerd.
- Local macOS 12.6.0 still cannot run workerd/miniflare (`miniflare` requires macOS 13.5+); that blocks only local runtime, not Linux CI.
- `src/live.config.ts` is auto-discovered by Astro; leaving it in `src/` broke the default static build. It is kept at `src/poc/live.config.ts` and copied only into an isolated throwaway runner for PoC runs.
- `src/middleware.ts` previously imported `jsdom` at module scope; `jsdom -> whatwg-url -> tr46` hits `require("punycode/")`, which the workerd bundle cannot resolve. Final fix: middleware uses `linkedom/worker` (Worker-compatible DOM parser) + existing `turndown` conversion, so the same extraction rules run in Node and Cloudflare Worker runtimes. It still prefers `main` (falls back to `body`), strips nav/footer/scripts/styles/sidebars/hidden content, preserves headings/paragraphs/links/lists/code blocks, and returns `text/markdown; charset=utf-8` with `Vary: Accept` and existing cache-control behavior. Normal HTML requests are unchanged; no silent HTML fallback for markdown requests.

## 4. Installation instructions

The repository tracks `package-lock.json`; use npm.

```bash
nvm use 24
npm ci
# Stage 1 PoC deps are already recorded in package.json and package-lock.json on this branch:
# emdash @emdash-cms/cloudflare @astrojs/cloudflare @astrojs/react react react-dom cf
```

If dependency entries change, refresh the tracked lockfile with:

```bash
npm install --package-lock-only --ignore-scripts
```

## 5. Safe PoC testing instructions

> Local macOS 12.6.0 cannot run workerd/miniflare. The validated runtime path is the Linux CI workflow below; local instructions remain for a supported machine.

### Preferred: temporary git worktree (no risk to current working files)

Run from the repository root. The worktree path must not already exist; the script refuses rather than overwriting. Cleanup runs on normal exit and on `INT`/`TERM`, and preserves the original exit status. All created files live inside the isolated worktree.

```bash
set -u
POC_ORIGIN=$(pwd)
POC_WORKTREE="${POC_WORKTREE:-/tmp/astro-batavia-emdash-poc}"

if [ -e "$POC_WORKTREE" ]; then
  echo "Refusing: $POC_WORKTREE already exists. Remove it manually or set POC_WORKTREE to a new path."
  exit 1
fi

# --detach: the branch may already be checked out in the main worktree
git worktree add --detach "$POC_WORKTREE" origin/codex/emdash-stage-1-poc || exit 1

cleanup() {
  status=$?
  cd "$POC_ORIGIN" 2>/dev/null || true
  rm -f "$POC_WORKTREE/src/live.config.ts" 2>/dev/null || true
  git worktree remove --force "$POC_WORKTREE" 2>/dev/null || true
  exit "$status"
}
trap cleanup EXIT INT TERM

cd "$POC_WORKTREE" || exit 1
cp src/poc/live.config.ts src/live.config.ts
npm ci
npm run dev -- --config astro.poc.config.mjs
```

This never deletes or overwrites files in the original working directory.

### 5.1 Linux CI runtime validation (validated)

Workflow: `.github/workflows/emdash-stage-1-runtime.yml` (`workflow_dispatch` + scoped push on this PoC branch only). It runs on `ubuntu-latest`, Node 24, no Cloudflare secrets, no deploy, no production D1/R2/DNS. It copies `src/poc/live.config.ts` and `cloudflare.poc.config.ts` into the throwaway runner only and removes them in cleanup.

Validated run: [50579582348](https://github.com/leonism/astro-batavia/actions/runs/50579582348) (commit `60054fa0ea702a5963b99c764419123d51970a0a`).

| Gate                        | Result             | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build success               | PASS               | `npm ci` clean install; default static build `445 page(s) built`; PoC server build completed with `astro.poc.config.mjs` / local Worker config.                                                                                                                                                                                                                                                                                                                                                                                   |
| Runtime success             | PASS               | `/_emdash/api/health` returned `200` `{product:"emdash", version:"1.8.0"}` on local dev runtime (`node v24.24.0`, `npm 11.21.3`).                                                                                                                                                                                                                                                                                                                                                                                                 |
| CMS functional success      | PASS               | setup status `needsSetup:true` before bootstrap; dev bypass created admin (`dev@emdash.local`, role 50) and issued PAT; `/api/auth/me` resolved admin; schema listed `pages,posts`; draft post created (`201`), published (`200`), public `/poc` rendered published title; page entry created/published and `/poc/page/stage-1-runtime-page` rendered `Found: yes`; R2 upload/download SHA-256 matched (`a4bcd7...3443`, 1x1 PNG); `EMDASH_ROOMS` DO websocket upgrade opened then closed `4403 "No valid token"` (instantiated). |
| Security validation success | PASS (smoke scope) | admin before setup redirected `302 -> /_emdash/admin/setup`; anonymous `GET /_emdash/api/content/posts` returned `401` before publish; draft title absent from public `/poc` before publish; second draft remained absent from public `/poc` after first publish while present in authenticated list; admin `/_emdash/admin/` served `200 text/html` after setup. Not a full security audit.                                                                                                                                      |

Commands in CI: `npm ci`, `npm run build:only`, `npx astro build --config astro.poc.config.mjs`, `npm run dev -- --config astro.poc.config.mjs` + `node scripts/emdash-poc-runtime-smoke.mjs`.

### Alternative: guarded file creation in the current worktree

Only safe when `src/live.config.ts` does not already exist. The original exit status is preserved.

```bash
if [ -e src/live.config.ts ]; then
  echo "Refusing: src/live.config.ts already exists; use the worktree procedure or restore it manually."
  exit 1
fi
cp src/poc/live.config.ts src/live.config.ts
cleanup() { status=$?; rm -f src/live.config.ts; exit "$status"; }
trap cleanup EXIT INT TERM
npm exec -- astro dev --config astro.poc.config.mjs
```

Never blindly overwrite or delete an existing `src/live.config.ts`.

Procedure checks performed (both paths exercised locally on Node 24): the worktree path refusal branch exits `1` without touching git state; the create/copy/trap path leaves the main worktree without `src/live.config.ts` and removes the temporary worktree; the script's own exit status is preserved through the trap.

## 6. Required environment variables

Do not commit real values.

- `EMDASH_ENCRYPTION_KEY` (required for EmDash secrets/plugin settings)
- Cloudflare local/dev bindings via wrangler/miniflare: `DB` (D1), `MEDIA` (R2), `EMDASH_ROOMS` (DO)
- Optional: `EMDASH_SITE_URL` for preview/passkey domain binding (per docs)

## 7. D1 setup and migration instructions (intended)

- Use isolated D1 binding `DB` (`astro-batavia-emdash-poc`) in `cloudflare.poc.config.ts`.
- For local dev, use Astro/wrangler local D1 state (miniflare). Not executed here.
- For a deployed isolated PoC, run `npm exec -- astro build --config astro.poc.config.mjs` then deploy with the cf CLI (`cf deploy --prebuilt`) after auth. EmDash auto-applies migrations on first request (default mode) unless a large migration requires the CLI.

## 8. R2 setup instructions (intended)

- Use isolated R2 binding `MEDIA` (`astro-batavia-emdash-poc-media`) in `cloudflare.poc.config.ts`.
- Validate upload/list/render via EmDash admin + media route. Not executed here.

## 9. Worker configuration

- `cloudflare.poc.config.ts`: PoC-only worker name `astro-batavia-emdash-poc`, `nodejs_compat`, D1/R2/DO bindings, `EmDashRoom` sqlite export. **No cron trigger**.
- `src/worker.ts`: exports `EmDashWorker` default + `EmDashRoom`/`EmDashRoomSite`/`PluginBridge`.
- `astro.poc.config.mjs`: `output:'server'`, `@astrojs/cloudflare()` adapter, React + EmDash integrations, D1/R2 adapters.

### Scheduled trigger decision

- EmDash Cloudflare docs state a Cron Trigger runs scheduled publishing, plugin tasks, backups, and maintenance.
- Stage 1 does not deploy or validate scheduled publishing/maintenance. A `* * * * *` trigger would create unexplained recurring execution if deployed.
- PoC config omits cron. Reintroduce only in isolated staging when schedule-dependent behavior is explicitly validated and documented.

## 10. EmDash administrative access instructions (validated smoke path)

- Linux CI copied `src/poc/live.config.ts` → `src/live.config.ts` and `cloudflare.poc.config.ts` → `cloudflare.config.ts` in a throwaway runner.
- Started `npm run dev -- --config astro.poc.config.mjs` (local workerd/miniflare bindings, no Cloudflare credentials).
- `GET /_emdash/admin/` before setup: `302` redirect to `/_emdash/admin/setup`.
- Dev-only bootstrap: `GET /_emdash/api/setup/dev-bypass?token=1` returned `200`, created admin `dev@emdash.local` (role 50), issued `ec_pat_…` token.
- `GET /_emdash/api/auth/me` with bearer token returned the admin identity.
- `GET /_emdash/admin/` after setup: `200 text/html` (23,980 bytes).

Full interactive admin UI walkthrough was not performed; smoke proves endpoint availability/auth gate, not every admin screen.

## 11. Content model implemented

Runtime-proven (seeded by EmDash default): collections `posts` and `pages` visible through `/ _emdash/api/schema/collections`.

PoC routes validated:

- `/poc` lists published posts via `getEmDashCollection('posts')`.
- `/poc/page/[slug]` reads a page via `getEmDashEntry('pages', slug)`.

Not implemented in this PoC: authors/pages/blocks schema customization, 5 required custom blocks, locales en/es/ja content model.

## 12. Portable Text implementation

Not implemented/validated.

## 13. Custom block implementation

Not implemented/validated.

## 14. Localization implementation

Not implemented/validated.

## 15. Draft/published content security findings

Validated (smoke scope, Linux CI run 50579582348):

- Anonymous `GET /_emdash/api/content/posts?limit=100` before publish: `401` (no anonymous content-list read).
- Draft post (`stage-1-runtime-smoke`, status draft) absent from public `/poc` before publish.
- Same post published via `POST /_emdash/api/content/posts/{id}/publish` (`200`, status `published`).
- Published title present on public `/poc` (`200`, no error marker).
- Second draft (`stage-1-runtime-smoke-draft-only`) created after publish: absent from public `/poc`, present in authenticated admin list.
- Public page route `/poc/page/stage-1-runtime-page` returned `200` and rendered published page content.

Not validated: admin preview-token draft visibility rules beyond route smoke, role matrix beyond admin PAT, XSS/content sanitization, real deployment security headers/WAF/edge behavior.

## 16. Test results and actual command output summaries

Local validation (macOS 12.6.0, Node `v24.14.1`, npm `11.21.3`):

| Command                                                 | Result                                                                |
| ------------------------------------------------------- | --------------------------------------------------------------------- |
| `npm run build:only`                                    | **pass** (445 pages).                                                 |
| `npx astro build --config astro.poc.config.mjs`         | **pass** (PoC server build).                                          |
| `npm exec astro build -- --config astro.poc.config.mjs` | **fail** (npm swallows `--config`; not a PoC incompatibility).        |
| `npm run dev -- --config astro.poc.config.mjs`          | **fail (local env blocker)**: workerd/miniflare requires macOS 13.5+. |
| `npx tsc --noEmit -p tsconfig.json`                     | **pass** after smoke-script typing fix.                               |
| `git diff --check`                                      | pass.                                                                 |

Linux CI runtime run [50579582348](https://github.com/leonism/astro-batavia/actions/runs/50579582348) (Ubuntu, Node `v24.24.0`, npm `11.21.3`, SHA `60054fa`):

| Command / gate                                                | Result                                                                                 |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `npm ci`                                                      | pass (clean install).                                                                  |
| `npm run build:only`                                          | pass (445 pages, 49.66s).                                                              |
| `npx astro build --config astro.poc.config.mjs`               | pass.                                                                                  |
| `npm run dev -- --config astro.poc.config.mjs` + smoke script | pass.                                                                                  |
| Worker health `/_emdash/api/health`                           | pass (`200`, product `emdash`, version `1.8.0`).                                       |
| D1 setup/init + migrations                                    | pass (`needsSetup:true` fresh, dev bypass bootstrap succeeded).                        |
| D1 CRUD/content lifecycle                                     | pass (create draft 201, publish 200, authenticated list sees drafts).                  |
| R2 media round-trip                                           | pass (upload 201, download 200, SHA-256 match, list count 1).                          |
| DO `EMDASH_ROOMS`                                             | pass (websocket opened, closed `4403 No valid token` = instantiated).                  |
| Admin endpoint                                                | pass (302 before setup, 200 HTML after setup).                                         |
| Draft/public security smoke                                   | pass (anonymous API 401, draft hidden public before/after publish, published visible). |

## 17. Known limitations

- Runtime proof is local-emulated workerd/miniflare on Linux CI only; no real Cloudflare Worker deployment, no remote D1/R2, no production credentials/routes/DNS.
- Local macOS 12.6.0 cannot run workerd/miniflare.
- No full admin UI manual walkthrough (only endpoint/auth smoke).
- No Portable Text rendering proof.
- No custom block rendering proof.
- No locale/translation runtime proof.
- No content migration.
- Security smoke is not a full audit (no role-matrix beyond admin PAT, no preview-token abuse tests, no edge/WAF/header audit).
- Middleware `Accept: text/markdown` negotiation uses `linkedom/worker` + `turndown` (no jsdom runtime dependency) so it works in Node and Worker runtimes; smoke test verifies Worker HTTP 200 `text/markdown` response. Normal HTML responses unaffected.
- PoC pages are isolated (`/poc*`), not wired into production routes.

## 18. Technical risks

- Real Cloudflare bindings/limits/permissions may differ from local emulation.
- `src/live.config.ts` auto-discovery conflicts with static default build unless isolated.
- Module-scope Node/DOM deps can break Worker bundling (seen/fixed: `jsdom` in middleware).
- Adding EmDash deps introduces large dependency surface and peer warning noise.
- Astro 7.5.2 + `@astrojs/cloudflare@15` peer range is narrow.

## 19. Recommended next step (still staged)

Runtime smoke gate is now green on Linux CI local emulation. Before Stage 2 migration work:

1. Decide/record go/no-go for Stage 2 scope (isolated staging Worker + real remote D1/R2, still no production cutover/content migration).
2. Validate against real Cloudflare staging resources (remote D1/R2/DO) with least-privilege credentials.
3. Implement/validate missing Stage 1 product requirements still unproven: Portable Text, 5 blocks, locales en/es/ja, full admin workflow.

## 20. Explicit go/no-go recommendation

**Conditional Go for Stage 2 _planning/isolation setup only_** (isolated staging, no production cutover, no content migration). **No-Go for production migration / Stage 2 feature-complete claim** until real staging resources and missing product requirements (Portable Text, blocks, locales, full admin workflow) are validated.

## 21. Cloudflare Pages failure (historical) - root cause and correction

- Observed: GitHub check-run `Cloudflare Pages` for the initial PR head `24e9e07` concluded `failure` (details URL points to the Cloudflare dashboard; the log is not publicly retrievable via API).
- Root cause (from the PR diff): the PR added EmDash deps to `package.json` and added `pnpm-lock.yaml`, but did **not** update the tracked `package-lock.json`. The repo tracks `package-lock.json`; npm-based CI/Pages install can fail on a `package.json`/lock mismatch.
- Corrections: refreshed the tracked `package-lock.json` from `package.json` using Node 24 (`npm install --package-lock-only --ignore-scripts`; lockfile sync only, not a clean install). Clean install was proven separately by Linux CI `npm ci` (run 50579582348). Removed `pnpm-lock.yaml` (repo uses the npm lockfile) to avoid package-manager detection conflict; renamed `cloudflare.config.ts` to `cloudflare.poc.config.ts` to avoid Cloudflare Pages/Workers config auto-detection in the static deployment. No production build config, deployment architecture, or existing build checks weakened.
- Result: Cloudflare Pages and Vercel checks passed on the corrected PR head (`e0fe177`).

## Unresolved decisions

- Supported local/CI environment for workerd/miniflare (macOS 13.5+ or Linux).
- Whether to keep dual config (`astro.config.mjs` static + `astro.poc.config.mjs` server) during migration phases.
- EmDash auth mode and secrets management for staging.
- D1/R2 provisioning owner and naming.
- Whether to enable DO co-editing in PoC/staging.
- Cron schedule/enablement for isolated staging (only after scheduled-publishing validation).
