# EmDash Stage 2A — Infrastructure Architecture (Planning)

Status: **planning only / no resources provisioned**. Date: 2026-12-20.

This document defines the target Cloudflare staging/production architecture for the EmDash migration. It does not authorize or execute provisioning, deployment, DNS changes, secret creation, or content migration.

## 1. Inputs and evidence

- Stage 0 (authoritative planning, on `dev`): `EMDASH_MIGRATION.md`, `EMDASH_ARCHITECTURE.md`, `EMDASH_CONTENT_MODEL.md`, `EMDASH_MIGRATION_MAPPING.md`, `EMDASH_ACCEPTANCE_CRITERIA.md`.
- Stage 1 PR: [#130](https://github.com/leonism/astro-batavia/pull/130) (`codex/emdash-stage-1-poc` -> `dev`, open/unmerged, head `47ccfd8f388592c61236b6f9b6ba611a30727160`, reviewed 2026-12-20).
- Verified Stage 1 CI evidence (Linux local workerd/miniflare emulation, not real Cloudflare): run [50591924047](https://github.com/leonism/astro-batavia/actions/runs/50591924047) PASS — `npm ci`, default static build (445 pages), PoC server build, Worker dev runtime health, D1 init/CRUD, R2 round-trip, EMDASH_ROOMS DO websocket, admin endpoint, draft/public isolation smoke, markdown negotiation `200 text/markdown`.
- Not verified by Stage 1: real Cloudflare deployment, remote D1/R2/DO, Workers plan limits, production/staging DNS/routes, secrets management, cron in deployed Worker, Portable Text/blocks/locales/full admin workflow, content migration.

## 2. Target runtime architecture

```text
Browser / bot
  -> Cloudflare Worker (Astro SSR + EmDash integration)
     -> D1 (EmDash content/config DB binding: DB)
     -> R2 (media objects binding: MEDIA)
     -> Durable Object EmDashRoom (co-editing rooms binding: EMDASH_ROOMS)
     -> Cron Trigger (scheduled publish/tasks/backups/maintenance)
     -> Secrets/env (runtime only)
  -> Static/public assets served by Worker assets
```

Responsibilities:

| Component                   | Responsibility                                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------------------- |
| Cloudflare Worker           | Astro server runtime, EmDash API/admin, route rendering, content negotiation, auth/session handling. |
| D1                          | EmDash structured content, relations, settings, menus, redirects, taxonomy records.                  |
| R2                          | Media objects; content stores references/URLs.                                                       |
| Durable Object `EmDashRoom` | Real-time co-editing rooms (EmDash Cloudflare template/Stage 1 PoC).                                 |
| Cron Trigger                | Scheduled publishing, plugin tasks, backups, maintenance (EmDash docs).                              |
| Astro frontend              | Existing routes/templates/design system/SEO/schema/redirect behavior preserved.                      |

## 3. Verified configuration baseline (sources)

Checked 2026-12-20.

| Fact                                                                                                                                                                        | Evidence                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| EmDash is Astro integration; Cloudflare path uses D1 + R2 + Workers.                                                                                                        | EmDash README/template; https://docs.emdashcms.com/deployment/cloudflare/                        |
| Astro app requires `output: "server"`, `adapter: cloudflare()`, `react()` integration, `emdash({ database: d1({binding:"DB"}), storage: r2({binding:"MEDIA"}) })`.          | EmDash Cloudflare docs; Stage 1 PoC.                                                             |
| Worker entrypoint re-exports `EmDashWorker` default, `EmDashRoom`, `EmDashRoomSite`, `PluginBridge` from `@emdash-cms/cloudflare/worker`.                                   | EmDash Cloudflare docs; template `src/worker.ts`.                                                |
| Cloudflare config includes `nodejs_compat`, D1 `DB`, R2 `MEDIA`, DO `EMDASH_ROOMS` (export `EmDashRoom`, sqlite storage class), cron trigger.                               | EmDash docs/template/Stage 1 PoC.                                                                |
| Cron runs scheduled publishing/plugin tasks/backups/maintenance; missing cron or missing scheduled handler breaks scheduled publishing.                                     | EmDash Cloudflare docs "Scheduled publishing".                                                   |
| `EmDashRoomSite` must be exported for co-editing rooms to load/save entries.                                                                                                | EmDash Cloudflare docs troubleshooting/co-editing.                                               |
| Site import/export needs Workers Paid (Free 10ms CPU unsuitable for media hashing); larger transfers may need higher CPU limit.                                             | EmDash Cloudflare docs "Site import and export".                                                 |
| Auto migrations apply on first request by default; large content migrations left to `emdash migrate` and worker answers 503 until applied.                                  | EmDash Cloudflare docs "Build and deploy".                                                       |
| Secrets must not be in config/source/import.meta.env; Worker secrets via `cf`/`wrangler secret put`; `EMDASH_ENCRYPTION_KEY` encrypts plugin secrets and must be backed up. | EmDash Cloudflare docs "Worker secrets" / "Secrets and key management" link.                     |
| Preview/staging must not point at production DB/bucket; previews have special caveats (shared resources, cron not run on Worker Previews, public setup wizard risk).        | EmDash Cloudflare docs "Preview deployments".                                                    |
| Astro on Workers: static assets via assets; SSR via `@astrojs/cloudflare` adapter; Node requirements for Astro 7.x >= 22.12.0. Repo currently uses Node >=24.               | https://developers.cloudflare.com/workers/framework-guides/web-apps/astro/ (checked 2026-12-20). |

## 4. Environment topology (required)

No staging or production Cloudflare resources exist in this repo. Names below are conventions only; actual names/IDs require owner confirmation.

| Resource                  | Staging                                    | Production                          | Rule                                                    |
| ------------------------- | ------------------------------------------ | ----------------------------------- | ------------------------------------------------------- |
| Worker                    | `astro-batavia-staging` (proposed)         | `astro-batavia-prod` (proposed)     | Dedicated per environment.                              |
| D1                        | `astro-batavia-staging`                    | `astro-batavia-prod`                | Dedicated; never shared.                                |
| R2                        | `astro-batavia-staging-media`              | `astro-batavia-prod-media`          | Dedicated; never shared.                                |
| DO binding `EMDASH_ROOMS` | staging Worker export                      | production Worker export            | Environment-local.                                      |
| Cron                      | staging schedule (explicit)                | production schedule (explicit)      | Separate; verify both.                                  |
| Secrets                   | staging-only                               | production-only                     | No reuse; no source control.                            |
| `EMDASH_ENCRYPTION_KEY`   | independent, backed up                     | independent, backed up              | Never reuse across envs without explicit rotation plan. |
| Deploy workflow           | explicit staging workflow, manual approval | separately authorized prod workflow | No automatic production deploy in this stage.           |

Isolation rules (non-negotiable):

- Staging D1/R2 IDs must differ from production and be recorded outside git.
- Staging secrets/keys never copied to production by default.
- Staging domains/routes must not overlap production routes.
- Migrations/seed/import actions run against intended environment only; command includes explicit env/name.
- Production deploy requires separate authorization after staging evidence.

## 5. Binding and config conventions

Application-level binding names (match EmDash adapters/PoC):

| Binding        | Kind                                        | Purpose                                                                          |
| -------------- | ------------------------------------------- | -------------------------------------------------------------------------------- |
| `DB`           | D1                                          | EmDash content/config database.                                                  |
| `MEDIA`        | R2                                          | Media object storage.                                                            |
| `EMDASH_ROOMS` | Durable Object namespace                    | Co-editing room class `EmDashRoom`.                                              |
| `ASSETS`       | Assets binding (Astro/CF adapter)           | Static assets (adapter-generated where applicable).                              |
| `SESSION`      | KV (if configured by Astro adapter/runtime) | Sessions when required by runtime; confirm generated config before provisioning. |

Config files (target, not created as production config in Stage 2A):

| File                                       | Role                                                                                                |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `astro.config.mjs` (future Stage 3+)       | Production server config with cloudflare adapter + emdash; preserves existing site behavior.        |
| `cloudflare.config.ts` or `wrangler.jsonc` | Worker/bindings/triggers/vars; v15 cf config path preferred only after verified toolchain decision. |
| `src/worker.ts`                            | Exports `EmDashWorker` default + `EmDashRoom` + `EmDashRoomSite` + `PluginBridge`.                  |
| `src/live.config.ts`                       | EmDash live collection loader for CMS-backed routes.                                                |

Do not copy `astro.poc.config.mjs` / `cloudflare.poc.config.ts` into production paths without a deliberate Stage 3 change review.

## 6. Deployment model

### Local development

- Use Node version supported by Astro/Workers toolchain (repo >=24; Astro 7.x requires >=22.12.0 per CF Astro guide).
- Run only isolated PoC/dev config. Do not switch default `astro.config.mjs` static build until Stage 3 migration plan is approved.
- Local emulation is not staging proof.

### Workflow note (verified)

Current workflows target `main` (`static.yml` deploys Pages on push to `main`; PR checks/lighthouse trigger on PRs to `main`). EmDash migration PRs target `dev`. A staging Cloudflare workflow must be explicitly designed for the chosen branch/environment model and must not reuse the Pages production path.

### Staging (future, separately authorized)

Prerequisites before any staging provisioning:

1. Infrastructure owner confirms Cloudflare account, zone/domain plan (or workers.dev only), Workers Paid/plan suitability, and permission to create Worker/D1/R2/DO resources.
2. Dedicated staging resource names/IDs approved.
3. Staging secrets created outside git (`EMDASH_ENCRYPTION_KEY`, auth/email/provider secrets as needed).
4. Staging workflow reviewed; manual trigger/approval only.
5. Rollback and backup procedure accepted.

Deployment shape (proposed):

- Build command: `npm ci && npx astro build --config <staging-config>` (exact config path decided in implementation stage).
- Deploy command (v15 path): `pnpm/npm exec cf deploy --prebuilt` equivalent, only after owner-approved staging setup.
- Verify: public page, `/_emdash/admin` login/setup, media upload/retrieve, cron tail, draft/public isolation, markdown negotiation, existing URL behavior for migrated/placeholder routes.

### Production (future, separately authorized)

- No production workflow created/enabled in Stage 2A.
- Requires staging pass, backup/restore drill evidence, explicit owner approval, and rollback plan.

## 7. Security and operational controls

- Admin auth: EmDash admin at `/_emdash/admin`; setup wizard creates initial admin on fresh DB (protect staging URL; complete setup immediately).
- Public vs authenticated: public routes render published content only; CMS API/auth boundaries validated in Stage 1 smoke but require real staging verification.
- Draft/preview isolation: drafts unpublished must not appear on public routes/API; preview tokens/URLs need staging verification.
- Cache-control: authenticated/admin responses must not be publicly cached; public cache rules only after explicit route-rule review.
- Secrets: runtime secrets via CF secret store; never in git, logs, or `import.meta.env`.
- Encryption key: `EMDASH_ENCRYPTION_KEY` backed up separately from D1 backup; rotation planned.
- Least privilege: deploy token scoped to staging resources only for staging; production separate.
- Observability: `wrangler/cf tail` or CF observability during verification; record deployment id/time.
- Backups: D1 export/backups and R2 object backup/restore plan before production; staging reset procedure documented.
- Rollback: redeploy previous known-good Worker version; keep DB migration/restore steps explicit.

## 8. Rollback / recovery (minimum)

| Scenario                  | Action                                                                                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| Bad staging deploy        | Redeploy previous staging build/version; do not touch prod.                                           |
| Bad migration on staging  | Restore staging D1 from backup/export; never run destructive fix on prod.                             |
| Secret leak suspicion     | Rotate affected secret/key per EmDash/CF procedure; assess encrypted data impact.                     |
| Wrong env target          | Stop; verify bindings/resource IDs; rotate any exposed credentials.                                   |
| Production issue (future) | Roll back Worker to last good version; disable cron if needed; restore DB only with approved runbook. |

## 9. Explicit exclusions (Stage 2A)

- No merge of PR #130.
- No Cloudflare resource creation/modification.
- No secrets created.
- No DNS/domain changes.
- No deployment execution.
- No `astro.config.mjs` output change.
- No frontend replacement/content migration/schema importer/block implementation.
