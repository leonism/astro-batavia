# EmDash Stage 2A — Infrastructure Architecture (Planning)

Status: **planning only / no resources provisioned**. Owner decisions recorded: 2026-12-20.

This document defines the target Cloudflare staging/production architecture for the EmDash migration. It does not authorize or execute provisioning, deployment, DNS changes, secret creation, or content migration.

## 1. Inputs and evidence

- Stage 0 (authoritative planning, on `dev`): `EMDASH_MIGRATION.md`, `EMDASH_ARCHITECTURE.md`, `EMDASH_CONTENT_MODEL.md`, `EMDASH_MIGRATION_MAPPING.md`, `EMDASH_ACCEPTANCE_CRITERIA.md`.
- Stage 1 PR: [#130](https://github.com/leonism/astro-batavia/pull/130) (`codex/emdash-stage-1-poc` -> `dev`, open/unmerged, head `47ccfd8f388592c61236b6f9b6ba611a30727160`, reviewed 2026-12-20).
- Verified Stage 1 CI evidence (Linux local workerd/miniflare emulation, not real Cloudflare): run [50591924047](https://github.com/leonism/astro-batavia/actions/runs/50591924047) PASS — `npm ci`, default static build (445 pages), PoC server build, Worker dev runtime health, D1 init/CRUD, R2 round-trip, EMDASH_ROOMS DO websocket, admin endpoint, draft/public isolation smoke, markdown negotiation `200 text/markdown`.
- Not verified by Stage 1: real Cloudflare deployment, remote D1/R2/DO, Workers plan limits, production/staging DNS/routes, secrets management, cron in deployed Worker, backup/restore, Portable Text/blocks/locales/full admin workflow, content migration.

## 2. Target runtime architecture

```text
Browser / bot
  -> Cloudflare Worker (Astro SSR + EmDash integration)
     -> D1 (EmDash content/config DB binding: DB)
     -> R2 (media objects binding: MEDIA)
     -> Durable Object EmDashRoom (co-editing rooms binding: EMDASH_ROOMS)
     -> Cron Trigger (scheduled publishing / supported scheduled plugin tasks)
     -> Secrets/env (runtime only)
  -> Static/public assets served by Worker assets
```

Responsibilities:

| Component                   | Responsibility                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Cloudflare Worker           | Astro server runtime, EmDash API/admin, route rendering, content negotiation, auth/session handling.         |
| D1                          | EmDash structured content, relations, settings, menus, redirects, taxonomy records.                          |
| R2                          | Media objects; content stores references/URLs.                                                               |
| Durable Object `EmDashRoom` | Real-time co-editing rooms (EmDash Cloudflare template/Stage 1 PoC).                                         |
| Cron Trigger                | Scheduled publishing and supported scheduled plugin tasks per EmDash docs. **Not a D1/R2 backup mechanism.** |
| Astro frontend              | Existing routes/templates/design system/SEO/schema/redirect behavior preserved.                              |

## 3. Verified configuration baseline (sources)

Checked 2026-12-20.

| Fact                                                                                                                                                                                                                           | Evidence                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| EmDash is Astro integration; Cloudflare path uses D1 + R2 + Workers.                                                                                                                                                           | EmDash README/template; https://docs.emdashcms.com/deployment/cloudflare/                         |
| Astro app requires `output: "server"`, `adapter: cloudflare()`, `react()` integration, `emdash({ database: d1({binding:"DB"}), storage: r2({binding:"MEDIA"}) })`.                                                             | EmDash Cloudflare docs; Stage 1 PoC.                                                              |
| Worker entrypoint re-exports `EmDashWorker` default, `EmDashRoom`, `EmDashRoomSite`, `PluginBridge` from `@emdash-cms/cloudflare/worker`.                                                                                      | EmDash Cloudflare docs; template `src/worker.ts`.                                                 |
| Cloudflare config includes `nodejs_compat`, D1 `DB`, R2 `MEDIA`, DO `EMDASH_ROOMS` (export `EmDashRoom`, sqlite storage class), cron trigger.                                                                                  | EmDash docs/template/Stage 1 PoC.                                                                 |
| EmDash docs state: "The Cron Trigger runs scheduled publishing, plugin tasks, backups, and maintenance." Scheduled publishing requires Cron Trigger + `scheduled` handler.                                                     | EmDash Cloudflare docs "Scheduled publishing" / "Configure bindings" (checked 2026-12-20).        |
| **Backup implication (planning):** EmDash cron may run EmDash maintenance tasks, but this does not replace an explicit D1/R2 backup/restore plan. D1 and R2 backup mechanisms must be documented/verified separately (see §8). | Inference from EmDash docs + Cloudflare product separation; owner verification required.          |
| `EmDashRoomSite` must be exported for co-editing rooms to load/save entries.                                                                                                                                                   | EmDash Cloudflare docs troubleshooting/co-editing.                                                |
| Site import/export needs Workers Paid (Free 10ms CPU unsuitable for media hashing); larger transfers may need higher CPU limit.                                                                                                | EmDash Cloudflare docs "Site import and export".                                                  |
| Auto migrations apply on first request by default; large content migrations left to `emdash migrate` and worker answers 503 until applied.                                                                                     | EmDash Cloudflare docs "Build and deploy".                                                        |
| Secrets must not be in config/source/import.meta.env; Worker secrets via `cf`/`wrangler secret put`; `EMDASH_ENCRYPTION_KEY` encrypts plugin secrets and must be backed up.                                                    | EmDash Cloudflare docs "Worker secrets" / "Secrets and key management" link.                      |
| Preview/staging must not point at production DB/bucket; previews have special caveats (shared resources, cron not run on Worker Previews, public setup wizard risk).                                                           | EmDash Cloudflare docs "Preview deployments".                                                     |
| Astro on Workers: static assets via assets; SSR via `@astrojs/cloudflare` adapter; Node requirements for Astro 7.x >= 22.12.0. Repo currently uses Node >=24.                                                                  | https://developers.cloudflare.com/workers/framework-guides/web-apps/astro/ (checked 2026-12-20).  |
| Stage 1 PoC toolchain evidence: `cf@^1.1.0` dev dependency and `cloudflare.config.ts` using `cf/config`; no real deploy command executed in Stage 1.                                                                           | PR #130 / `origin/codex/emdash-stage-1-poc` `package.json`, `cloudflare.poc.config.ts`, workflow. |
| EmDash CF docs (v15 + `cloudflare.config.ts`) show deploy path: `pnpm build` then `pnpm exec cf deploy --prebuilt`; mode-based preview uses `astro build --mode preview` and `cf deploy --prebuilt --mode preview`.            | EmDash Cloudflare docs "Build and deploy" / "Preview deployments" (checked 2026-12-20).           |

## 4. Environment topology (required)

No staging or production Cloudflare resources exist in this repo. Owner confirmed the Free plan and `workers.dev` for initial staging. Proposed resource names remain conventions pending availability checks; production domain/DNS remain out of scope.

| Resource                  | Staging                                    | Production                          | Rule                                                    |
| ------------------------- | ------------------------------------------ | ----------------------------------- | ------------------------------------------------------- |
| Worker                    | `astro-batavia-staging` (proposed)         | `astro-batavia-prod` (proposed)     | Dedicated per environment.                              |
| D1                        | `astro-batavia-staging`                    | `astro-batavia-prod`                | Dedicated; never shared.                                |
| R2                        | `astro-batavia-staging-media`              | `astro-batavia-prod-media`          | Dedicated; never shared.                                |
| DO binding `EMDASH_ROOMS` | staging Worker export                      | production Worker export            | Environment-local.                                      |
| Cron                      | staging schedule (explicit)                | production schedule (explicit)      | Separate; verify both. Cron is not backup.              |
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

| File                                     | Role                                                                                                     |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `astro.config.mjs` (future Stage 3+)     | Production server config with cloudflare adapter + emdash; preserves existing site behavior.             |
| `cloudflare.config.ts` (future Stage 3+) | Mode-based CF config (`staging`/`production`) with dedicated Worker/D1/R2/DO names; no shared resources. |
| `src/worker.ts`                          | Exports `EmDashWorker` default + `EmDashRoom` + `EmDashRoomSite` + `PluginBridge`.                       |
| `src/live.config.ts`                     | EmDash live collection loader for CMS-backed routes.                                                     |

Do not copy `astro.poc.config.mjs` / `cloudflare.poc.config.ts` into production paths without a deliberate Stage 3 change review.

## 6. Deployment model

### Workflow note (verified)

Current workflows target `main` (`static.yml` deploys Pages on push to `main`; PR checks/lighthouse trigger on PRs to `main`). EmDash migration PRs target `dev`. A staging Cloudflare workflow must be explicitly designed for the chosen branch/environment model and must not reuse the Pages production path.

### Toolchain decision (resolved for Stage 2A planning)

Selected toolchain: **Cloudflare CLI `cf` (npm package `cf`) + `cloudflare.config.ts` (`cf/config`)** — the same toolchain family declared by Stage 1 PoC (`cf@^1.1.0`) and documented by EmDash for `@astrojs/cloudflare` v15.

Not selected: Wrangler-first workflow, mixed `cf`/Wrangler commands, or Pages deploy path.

Unresolved implementation details (must be verified before execution): exact pinned `cf` version for Stage 3, whether `cf deploy --prebuilt` is the correct upload mode for the final Astro v7/adapter output in this repo, and CI authentication mechanism. These require a staging-account dry run; do not guess.

### Staging build/deploy commands (proposed, unverified until staging dry run)

Preconditions (all required):

- Staging Cloudflare resources exist and are named/IDed only for staging.
- `cloudflare.config.ts` is mode-based and contains a `staging` mode that references only staging Worker/D1/R2/DO names.
- CI uses staging-scoped `CLOUDFLARE_API_TOKEN` (or equivalent CF auth) from GitHub staging environment secrets; no production token available to staging job.
- No production config mode/name is selected.

Build (staging):

```sh
npm ci
npx astro build --config astro.staging.config.mjs --mode staging
```

Pre-deploy guard (required):

```sh
test -f cloudflare.config.ts
node -e "const fs=require('fs');const s=fs.readFileSync('cloudflare.config.ts','utf8');if(!s.includes('astro-batavia-staging')){console.error('missing staging worker name');process.exit(1)};if(s.includes('astro-batavia-prod')){console.error('prod name present in staging config');process.exit(1)}"```

Deploy (staging, proposed):

```sh
npx cf@<PINNED_VERIFIED_VERSION> deploy --prebuilt --mode staging
```

Notes:

- `--mode staging` must correspond to the staging-only branch in `cloudflare.config.ts` (same mechanism documented by EmDash for `--mode preview`).
- `--prebuilt` is the EmDash-documented v15 path; verify against the actual build output before first staging deploy.
- The exact command is **not verified** against this repo's real Cloudflare account/resources. A dry run in an authorized staging account is required before marking this resolved.
- Production deploy command must use `--mode production` only in a separately authorized production workflow with production-scoped credentials and manual approval. No production workflow is created in Stage 2A.

### Local development

- Use Node version supported by Astro/Workers toolchain (repo >=24; Astro 7.x requires >=22.12.0 per CF Astro guide).
- Run only isolated PoC/dev config. Do not switch default `astro.config.mjs` static build until Stage 3 migration plan is approved.
- Local emulation is not staging proof.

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
- Observability: `cf`/Wrangler-equivalent tail or CF observability during verification; record deployment id/time.
- Backups: see §8. No backup is assumed tested.

## 8. Backup and disaster recovery (planning)

**No backup/restore has been tested.** Owner-approved recovery objectives are RPO <= 24 hours and RTO <= 1 business day. Backup mechanisms, frequency implementation, retention, and restore evidence remain unverified.

### 8.1 D1 (content/config database)

- Cloudflare Free-plan D1 Time Travel provides a 7-day point-in-time recovery window. Treat this as a short recovery layer, not as the sole independent backup or as satisfying longer retention.
- Independent D1 export backups are still required to meet the approved RPO and retention policy. The exact export/restore command and destination must be verified against the Free plan before implementation.

| Item                 | Proposed value                                                                                                                                                            | Status                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Mechanism            | Cloudflare D1 export/backup capability (native CF feature) **or** scheduled `wrangler/cf d1 export` to controlled storage; exact method requires owner/plan verification. | Unverified — verify the Free-plan API/CLI export and restore path. |
| Frequency            | At least daily; before every schema migration/import; before production deploy.                                                                                           | Proposed, not approved.                                         |
| Retention            | 30 daily + 12 monthly (minimum proposal).                                                                                                                                 | Proposed, not approved.                                         |
| Encryption           | Encrypted at rest in backup storage; access limited to backup owner/operators.                                                                                            | Proposed.                                                       |
| Access control       | Least-privilege CF token for export; backup bucket/storage separate credentials.                                                                                          | Proposed.                                                       |
| Ownership/monitoring | Named owner; alert on failed/missing backup job.                                                                                                                          | Unassigned.                                                     |
| RPO target           | <= 24 hours; take an additional verified backup before migrations and risky deployments.                                                                                  | Owner-approved objective; implementation pending.               |
| RTO target           | Restore service within one business day.                                                                                                                                    | Owner-approved objective; restore drill pending.                |

### 8.2 R2 (media objects)

- Do not assume native R2 object versioning or replication is available/enabled. Verify the chosen backup method and prove a restore before relying on it.

| Item                 | Proposed value                                                                                                                                                                                                                         | Status                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Mechanism            | R2 object versioning/lifecycle and/or scheduled copy to a separate backup bucket/account (native CF features where available; cross-bucket copy/sync may require managed job). Exact capability requires CF plan/feature verification. | Unverified — do not assume versioning/replication is enabled. |
| Frequency            | Continuous versioning if enabled; otherwise scheduled incremental copy at least daily.                                                                                                                                                 | Proposed, not approved.                                       |
| Retention            | Match or exceed D1 retention; media delete tombstones retained >= 30 days.                                                                                                                                                             | Proposed, not approved.                                       |
| Encryption/access    | CF-managed encryption at rest; backup location encrypted; least-privilege access.                                                                                                                                                      | Proposed.                                                     |
| Ownership/monitoring | Named owner; alert on failed sync/versioning gaps.                                                                                                                                                                                     | Unassigned.                                                   |

### 8.3 D1/R2 consistency

- D1 stores content records that reference R2 media objects/URLs. Backups are not atomic across D1 and R2.
- Restore order: restore R2 media first (or ensure media snapshot is same-or-newer than D1 snapshot), then restore D1. This avoids published records pointing to missing media.
- Consistency rule: a D1 restore point is valid only when every referenced media object exists in R2 backup/snapshot taken at or before/covering the same recovery window.
- After restore, run integrity check: sample published posts/pages with media refs and verify HTTP/object existence.
- Import/migration jobs must record timestamp and backup IDs for both D1 and R2.

### 8.4 Restoration procedure (minimum)

1. Freeze writes/deploys; disable cron if running.
2. Identify target restore point (timestamp + D1 export + R2 snapshot/copy).
3. Restore R2 objects to staging recovery bucket/namespace (never overwrite prod first).
4. Restore D1 export to staging recovery DB.
5. Run integrity check (record counts, sample content, media reference resolution).
6. Validate admin login, draft/public isolation, markdown negotiation, key public routes.
7. Only after staging recovery passes, plan production restore with owner approval.

### 8.5 Staging restore drill (required before production)

- Perform at least one restore drill on staging before any production migration.
- Evidence required: backup IDs/timestamps, restore commands/log refs, integrity check results, media reference check, pass/fail decision, operator name/date.
- No production migration until drill evidence is recorded.

### 8.6 Ownership and governance

- The account owner is accountable for encryption-key custody, backup/recovery policy, access approval, and accepting restore-drill results.
- Routine backup execution, integrity checks, alerting, and restore automation should be implemented as documented technical operations. The owner is not expected to perform every routine backup manually.
- Keep `EMDASH_ENCRYPTION_KEY` escrowed separately from D1 exports and R2 copies. Loss of this key may make encrypted plugin secrets unrecoverable.
- Retention proposal (30 daily + 12 monthly) remains unapproved. Confirm storage cost, export capability, and restore duration before adopting it.

## 9. Rollback / recovery

| Scenario                  | Action                                                                                                      |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Bad staging deploy        | Redeploy previous staging build/version; do not touch prod.                                                 |
| Bad migration on staging  | Restore staging D1/R2 per §8.4; never run destructive fix on prod.                                          |
| Secret leak suspicion     | Rotate affected secret/key per EmDash/CF procedure; assess encrypted data impact.                           |
| Wrong env target          | Stop; verify bindings/resource IDs; rotate any exposed credentials.                                         |
| Production issue (future) | Roll back Worker to last good version; disable cron if needed; restore DB/media only with approved runbook. |

## 10. Explicit exclusions (Stage 2A)

- No merge of PR #130.
- No Cloudflare resource creation/modification.
- No secrets created.
- No DNS/domain changes.
- No deployment execution.
- No `astro.config.mjs` output change.
- No frontend replacement/content migration/schema importer/block implementation.
