# EmDash Stage 1 PoC

## Status

**Incomplete / No-Go for Stage 2 as executed in this environment.**

Stage 1 was started only after confirming PR #129 was merged into `dev`. This PoC proves dependency installation and initial Astro/EmDash/Cloudflare integration wiring, but **did not** prove Cloudflare Worker runtime, EmDash admin, D1, R2, Portable Text lifecycle, block rendering, localization runtime, or draft/public security behavior. A local environment blocker prevented the required Cloudflare runtime build.

## 1. Executive summary

- PR #129 merged into `dev` (verified via GitHub API: merged `2026-12-19T16:31:11Z`, base `dev`).
- Stage 1 branch created from latest `origin/dev` (`4a5dd36790ffeabb5e9621b35132f14a8f12f881`).
- Packages installed successfully: `emdash@1.8.0`, `@emdash-cms/cloudflare@1.8.0`, `@astrojs/cloudflare@15.0.0`, `@astrojs/react@7.1.10`, `react@18.3.1`, `react-dom@18.3.1`, `cf@1.2.0` (dev).
- Added isolated PoC wiring files: `astro.poc.config.mjs`, `cloudflare.poc.config.ts`, `src/worker.ts`, `src/poc/live.config.ts` (moved out of default location to protect static build), `src/poc/emdash-poc-integration.mjs`, `src/poc/pages/*`.
- `astro build --config astro.poc.config.mjs` failed before app build due local runtime blocker: workerd/miniflare cannot run on macOS 12.6.0 (requires macOS 13.5+).
- Existing static app default build passes on Node 24 with PoC deps/config present (`pnpm run build:only` exit 0).
- CI fix: Cloudflare Pages failure root cause was stale tracked `package-lock.json` (not updated after adding deps) while `package.json` changed; lockfile synced.
- Cron trigger removed from PoC `cloudflare.poc.config.ts` (not required for Stage 1; see section 9).
- No production Cloudflare resources created/modified. No secrets committed. No existing content/routes/services removed.

## 2. Architecture implemented (PoC wiring only)

Isolated PoC config (not default):

```text
astro.poc.config.mjs (output: server, adapter: cloudflare, react + emdash integration, PoC route injection)
  -> src/worker.ts (exports EmDashWorker/EmDashRoom/EmDashRoomSite/PluginBridge)
  -> cloudflare.poc.config.ts (D1/R2/DO bindings, nodejs_compat, cron trigger; names are PoC-local)
  -> src/poc/live.config.ts (emdashLoader live collection) [must be copied to src/live.config.ts for PoC run]
  -> src/poc/pages/* injected as /poc and /poc/page/[slug] (server routes)
```

Existing default static app remains configured by `astro.config.mjs` (`output: static`) and unchanged.

## 3. Dependency versions and compatibility findings

| Package | Version | Result |
|---|---:|---|
| Existing Astro | 7.5.2 | unchanged |
| Node (local) | v22.23.5 | below repo engine `>=24` / `.nvmrc` 24; install/build attempted anyway |
| emdash | 1.8.0 | installed |
| @emdash-cms/cloudflare | 1.8.0 | installed |
| @astrojs/cloudflare | 15.0.0 | installed; peer `astro:^7.5.0` matches repo |
| @astrojs/react | 7.1.10 | installed |
| react/react-dom | 18.3.1 | installed |
| cf (CLI) | 1.2.0 | installed (dev) |

Findings:
- npm/pnpm install succeeded (peer warnings for unrelated TS-eslint vs TS 7.x already present in repo ecosystem).
- workerd build script was ignored by pnpm (`pnpm approve-builds` needed if used).
- `@astrojs/cloudflare@15` PoC build path required local workerd/miniflare runtime and failed on macOS 12.6.0.
- `astro.config` + emdash integration wiring compiles to the point of Cloudflare/miniflare initialization; runtime validation blocked.
- `src/live.config.ts` is auto-discovered by Astro; leaving it in `src/` broke default static build. It was moved to `src/poc/live.config.ts` to preserve existing app.

## 4. Installation instructions

```bash
pnpm install
# Stage 1 PoC deps already recorded in package.json/lockfile on this branch:
# emdash @emdash-cms/cloudflare @astrojs/cloudflare @astrojs/react react react-dom cf
```

## 5. Safe PoC testing instructions (intended)

> Not fully validated in this environment due macOS 12.6.0 workerd blocker.

### Preferred: temporary git worktree (no risk to current working files)

```bash
git worktree add /tmp/astro-batavia-emdash-poc codex/emdash-stage-1-poc
cd /tmp/astro-batavia-emdash-poc
cp src/poc/live.config.ts src/live.config.ts
pnpm install
pnpm exec astro dev --config astro.poc.config.mjs
# cleanup: remove temp worktree when done
cd -
git worktree remove /tmp/astro-batavia-emdash-poc
```

### Alternative: guarded backup/restore in current worktree

Only if you do not already have `src/live.config.ts`.

```bash
test ! -e src/live.config.ts || { echo "Refusing: src/live.config.ts already exists; back it up/restore manually."; exit 1; }
cp src/poc/live.config.ts src/live.config.ts
trap 'rm -f src/live.config.ts' EXIT
pnpm exec astro dev --config astro.poc.config.mjs
```

Never blindly overwrite or delete an existing `src/live.config.ts`.

## 6. Required environment variables

Do not commit real values.

- `EMDASH_ENCRYPTION_KEY` (required for EmDash secrets/plugin settings)
- Cloudflare local/dev bindings via wrangler/miniflare: `DB` (D1), `MEDIA` (R2), `EMDASH_ROOMS` (DO)
- Optional: `EMDASH_SITE_URL` for preview/passkey domain binding (per docs)

## 7. D1 setup and migration instructions (intended)

- Use isolated D1 binding `DB` (`astro-batavia-emdash-poc`) in `cloudflare.poc.config.ts`.
- For local dev, use Astro/wrangler local D1 state (miniflare). Not executed here.
- For deployed isolated PoC, run `pnpm build --config astro.poc.config.mjs` then `pnpm exec cf deploy --prebuilt` after auth; EmDash auto-applies migrations on first request (default mode) unless large migration requires CLI.

## 8. R2 setup instructions (intended)

- Use isolated R2 binding `MEDIA` (`astro-batavia-emdash-poc-media`) in `cloudflare.poc.config.ts`.
- Validate upload/list/render via EmDash admin + media route. Not executed here.

## 9. Worker configuration

- `cloudflare.poc.config.ts`: PoC-only worker name `astro-batavia-emdash-poc`, `nodejs_compat`, D1/R2/DO bindings, `EmDashRoom` sqlite export. **No cron trigger**.
- `src/worker.ts`: exports `EmDashWorker` default + `EmDashRoom`/`EmDashRoomSite`/`PluginBridge`.
- `astro.poc.config.mjs`: `output:'server'`, `@astrojs/cloudflare()` adapter, React + EmDash integrations, D1/R2 adapters.

### Scheduled trigger decision
- EmDash Cloudflare docs state Cron Trigger runs scheduled publishing, plugin tasks, backups, and maintenance.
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

| Command | Result |
|---|---|
| `git fetch origin --prune` | pass |
| PR #130 check/log inspection (GitHub API) | Cloudflare Pages check-run failure observed for `24e9e07`; Vercel status failure also observed. Cloudflare logs not accessible via public API (dashboard-only URL). |
| `source ~/.nvm/nvm.sh && nvm use 24.14.1 && node -v` | `v24.14.1` |
| `npm install --package-lock-only --ignore-scripts` (Node 24) | pass; synced tracked `package-lock.json` with new deps |
| `npm run build:only` (Node 24, default static app) | **pass** (exit 0). 445 page(s) built. |
| `npm run lint` (Node 24) | **fail (pre-existing tooling mismatch)**: `typescript-eslint does not support TS 7.0` |
| `npm run format:check` (Node 24) | **fail (pre-existing repo-wide)**: Prettier reports existing codebase files (not modified by this PoC correction) |
| `pnpm exec astro build --config astro.poc.config.mjs` (Node 24) | **fail (local env blocker)**: workerd/miniflare unsupported on macOS 12.6.0 (requires 13.5+) |
| `git diff --check` | pass |

## 17. Known limitations

- No Cloudflare Worker runtime validation on this machine.
- No EmDash admin/auth flow validation.
- No D1/R2 runtime CRUD/media proof.
- No Portable Text rendering proof.
- No custom block rendering proof.
- No locale/translation runtime proof.
- No draft/public access security proof.
- PoC pages are isolated and not wired into production routes; live config requires manual copy to `src/live.config.ts` for PoC.

## 18. Technical risks

- macOS/tooling blocker may mask further incompatibilities.
- `src/live.config.ts` auto-discovery conflicts with static default build unless isolated.
- Adding EmDash deps introduces large dependency surface and peer warning noise.
- Astro 7.5.2 + `@astrojs/cloudflare@15` peer is narrow; runtime still unproven.
- Worker runtime differences may break existing Node-dependent code paths (middleware/markdown negotiation/scripts).
- Cloudflare Pages/npm CI can fail when tracked `package-lock.json` drifts from `package.json`; keep lockfile synced.

## 19. Recommended Stage 2 architecture

Do not proceed to Stage 2 until Stage 1 passes on supported environment (macOS 13.5+ / Linux CI) with isolated Cloudflare dev resources.

Recommended next step:
1. Run PoC on supported runner.
2. Validate EmDash admin + D1 + R2 + Portable Text + 5 blocks + 3 locales + draft isolation.
3. Only then design Stage 2 isolated staging Worker/D1/R2/cron/secrets.

## 20. Explicit go/no-go recommendation

**No-Go** for Stage 2 (and no migration). Feasibility gate not passed due missing runtime evidence.

## 21. Cloudflare Pages failure (PR #130) - root cause and correction

- Observed: GitHub check-run `Cloudflare Pages` for commit `24e9e07` concluded `failure` (details URL points to Cloudflare dashboard; log not publicly retrievable via API).
- Root cause (from PR diff): this PR added EmDash deps to `package.json` and added `pnpm-lock.yaml`, but did **not** update tracked `package-lock.json`. Repo already tracked `package-lock.json`; npm-based CI/Pages install can fail on package.json/lock mismatch.
- Corrections: synced tracked `package-lock.json` using Node 24 (`npm install --package-lock-only --ignore-scripts`); removed `pnpm-lock.yaml` (repo uses npm lockfile) to avoid package-manager detection conflict; renamed `cloudflare.config.ts` to `cloudflare.poc.config.ts` to avoid Cloudflare Pages/Workers config auto-detection in static deployment. No production build config, deployment architecture, or existing build checks weakened.

## Unresolved decisions

- Supported local/CI environment for workerd/miniflare (macOS 13.5+ or Linux).
- Whether to keep dual config (`astro.config.mjs` static + `astro.poc.config.mjs` server) during migration phases.
- EmDash auth mode and secrets management for staging.
- D1/R2 provisioning owner and naming.
- Whether to enable DO co-editing in PoC/staging.
- Cron schedule/enablement for isolated staging (only after scheduled-publishing validation).
