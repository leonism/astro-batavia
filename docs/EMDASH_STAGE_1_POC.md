# EmDash Stage 1 PoC

## Status

**Incomplete / No-Go for Stage 2 as executed in this environment.**

Stage 1 was started only after confirming PR #129 was merged into `dev`. This PoC proves dependency installation, the isolated Astro/EmDash/Cloudflare server build, and that the existing static app is unaffected. It **did not** prove Cloudflare Worker runtime, EmDash admin, D1, R2, Portable Text lifecycle, block rendering, localization runtime, or draft/public security behavior: the local dev/Worker runtime is blocked because workerd/miniflare requires macOS 13.5+ while this machine runs macOS 12.6.0.

## 1. Executive summary

- PR #129 merged into `dev` (verified via GitHub API: merged `2026-12-19T16:31:11Z`, base `dev`).
- Stage 1 branch created from latest `origin/dev` (`4a5dd36790ffeabb5e9621b35132f14a8f12f881`).
- Packages installed successfully: `emdash@1.8.0`, `@emdash-cms/cloudflare@1.8.0`, `@astrojs/cloudflare@15.0.0`, `@astrojs/react@7.1.10`, `react@18.3.1`, `react-dom@18.3.1`, `cf@1.2.0` (dev).
- Added isolated PoC wiring files: `astro.poc.config.mjs`, `cloudflare.poc.config.ts`, `src/worker.ts`, `src/poc/live.config.ts` (kept out of `src/live.config.ts` to protect the default static build), `src/poc/emdash-poc-integration.mjs`, `src/poc/pages/*`.
- The PoC server build (`npx astro build --config astro.poc.config.mjs`) **passes** on Node 24 and emits `.cloudflare/output/v1/workers/default`.
- The PoC dev server cannot start on this machine: miniflare/workerd refuses to run on macOS 12.6.0 (requires macOS 13.5+). Runtime behavior is therefore unverified.
- Existing static app default build passes on Node 24 with PoC deps/config present (`npm run build:only` exit 0, 445 pages).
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
- The PoC dev server launches miniflare/workerd and fails on macOS 12.6.0; runtime validation is blocked, not the build.
- `src/live.config.ts` is auto-discovered by Astro; leaving it in `src/` broke the default static build. It is kept at `src/poc/live.config.ts` and copied only into an isolated worktree for PoC runs.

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

## 5. Safe PoC testing instructions (intended)

> Runtime not validated in this environment: the dev server requires workerd/miniflare, which does not run on macOS 12.6.0.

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

## 10. EmDash administrative access instructions (intended)

- Start PoC dev server (`astro.poc.config.mjs`).
- Open `/_emdash/admin/`.
- Complete setup wizard / sign in with configured auth.
- Not executed in this environment.

## 11. Content model implemented

No runtime-backed EmDash schema created (blocked before runtime). PoC code includes route scaffolding for:

- Posts collection query (`getEmDashCollection('posts')`) on `/poc`.
- Page entry query (`getEmDashEntry('pages', { slug })`) on `/poc/page/[slug]`.

Intended Stage 1 schema (not implemented): posts, authors, pages, blocks (hero/featureGrid/cta/featuredPosts/faq), locales en/es/ja.

## 12. Portable Text implementation

Not implemented/validated. Blocker prevented runtime.

## 13. Custom block implementation

Not implemented/validated. Existing Astro components identified for reuse in Stage 0 remain target mapping.

## 14. Localization implementation

Not implemented/validated.

## 15. Draft/published content security findings

Not validated. No public/draft runtime evidence.

## 16. Test results and actual command output summaries

Validation environment: Node `v24.14.1`, npm `11.21.3`. Canonical tracked lockfile: `package-lock.json`.

| Command                                                                    | Result                                                                                                                         |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `git fetch origin --prune`                                                 | pass                                                                                                                           |
| `source ~/.nvm/nvm.sh && nvm use 24.14.1 && node -v`                       | `v24.14.1`                                                                                                                     |
| `npm install --package-lock-only --ignore-scripts` (Node 24)               | pass; tracked `package-lock.json` synced with new deps                                                                         |
| `npm run build:only` (Node 24, default static app)                         | **pass** (exit 0). 445 page(s) built.                                                                                          |
| `npm run lint` (Node 24)                                                   | **fail (pre-existing tooling mismatch)**: `typescript-eslint does not support TS 7.0`                                          |
| `npm run format:check` (Node 24)                                           | **fail (pre-existing repo-wide)**: Prettier reports existing codebase files (not modified by this correction)                  |
| PoC server build `npx astro build --config astro.poc.config.mjs` (Node 24) | **pass** (exit 0). Server built; output in `.cloudflare/output/v1/workers/default`.                                            |
| PoC dev server `npx astro dev --config astro.poc.config.mjs` (Node 24)     | **fail (local environment blocker)**: `Unsupported macOS version ... minimum requirement is macOS 13.5.0+` (miniflare/workerd) |
| `git diff --check`                                                         | pass                                                                                                                           |

Current PR head check conclusions are recorded on PR #130.

## 17. Known limitations

- No Cloudflare Worker runtime validation on this machine (dev server blocked by workerd on macOS 12.6.0).
- No EmDash admin/auth flow validation.
- No D1/R2 runtime CRUD/media proof.
- No Portable Text rendering proof.
- No custom block rendering proof.
- No locale/translation runtime proof.
- No draft/public access security proof.
- PoC pages are isolated and not wired into production routes; a PoC run requires `src/live.config.ts` inside an isolated worktree (see section 5).

## 18. Technical risks

- macOS/tooling blocker may mask further incompatibilities.
- `src/live.config.ts` auto-discovery conflicts with the static default build unless isolated.
- Adding EmDash deps introduces large dependency surface and peer warning noise.
- Astro 7.5.2 + `@astrojs/cloudflare@15` peer is narrow; runtime still unproven.
- Worker runtime differences may break existing Node-dependent code paths (middleware/markdown negotiation/scripts).
- Cloudflare Pages/npm CI can fail when the tracked `package-lock.json` drifts from `package.json`; keep the lockfile synced.

## 19. Recommended Stage 2 architecture

Do not proceed to Stage 2 until Stage 1 passes on a supported environment (macOS 13.5+ / Linux CI) with isolated Cloudflare dev resources. The build already succeeds; the missing evidence is runtime.

Recommended next step:

1. Run the PoC on a supported runner.
2. Start the dev/Worker runtime and validate EmDash admin + D1 + R2 + Portable Text + 5 blocks + 3 locales + draft isolation.
3. Only then design Stage 2 isolated staging Worker/D1/R2/secrets.

## 20. Explicit go/no-go recommendation

**No-Go** for Stage 2 (and no migration). Build feasibility is proven, but the runtime feasibility gate is not passed due to missing runtime evidence.

## 21. Cloudflare Pages failure (historical) - root cause and correction

- Observed: GitHub check-run `Cloudflare Pages` for the initial PR head `24e9e07` concluded `failure` (details URL points to the Cloudflare dashboard; the log is not publicly retrievable via API).
- Root cause (from the PR diff): the PR added EmDash deps to `package.json` and added `pnpm-lock.yaml`, but did **not** update the tracked `package-lock.json`. The repo tracks `package-lock.json`; npm-based CI/Pages install can fail on a `package.json`/lock mismatch.
- Corrections: synced the tracked `package-lock.json` using Node 24 (`npm install --package-lock-only --ignore-scripts`); removed `pnpm-lock.yaml` (repo uses the npm lockfile) to avoid package-manager detection conflict; renamed `cloudflare.config.ts` to `cloudflare.poc.config.ts` to avoid Cloudflare Pages/Workers config auto-detection in the static deployment. No production build config, deployment architecture, or existing build checks weakened.
- Result: Cloudflare Pages and Vercel checks passed on the corrected PR head (`e0fe177`).

## Unresolved decisions

- Supported local/CI environment for workerd/miniflare (macOS 13.5+ or Linux).
- Whether to keep dual config (`astro.config.mjs` static + `astro.poc.config.mjs` server) during migration phases.
- EmDash auth mode and secrets management for staging.
- D1/R2 provisioning owner and naming.
- Whether to enable DO co-editing in PoC/staging.
- Cron schedule/enablement for isolated staging (only after scheduled-publishing validation).
