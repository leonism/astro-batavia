# EmDash Stage 2A — Preflight & Readiness (Planning)

Status: **planning only / no resources provisioned**. Owner decisions recorded: 2026-12-20.

Purpose: record verified facts, owner-confirmed constraints, remaining unknowns, and the exact gates before any Cloudflare staging resource is created.

## Owner-confirmed decisions (2026-12-20)

- Cloudflare account is controlled by the project owner. Do not record account login email or credentials in this repository.
- Initial plan: **Workers Free**. Do not assume Paid-only capabilities are available.
- Initial staging hostname: Cloudflare-provided **`workers.dev`** subdomain. No custom domain or DNS change is authorized.
- Production domain and DNS remain untouched and outside this stage.
- The owner is accountable for `EMDASH_ENCRYPTION_KEY` custody and backup/recovery governance. Routine backup execution, monitoring, and restore automation should be implemented technically and documented.
- Approved recovery objectives: **RPO <= 24 hours** and **RTO <= 1 business day**.
- Staging data must be synthetic/test data only unless separately approved.
- These confirmations do **not** authorize provisioning, secret creation, deployment, or DNS changes.

## 1. Verified facts

| Item                                                                                                                                                                | Evidence                                                                                                           | Status                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| Base branch is `dev`; PR #130 open/unmerged (`codex/emdash-stage-1-poc` -> `dev`).                                                                                  | GitHub PR #130 API/body; local git.                                                                                | Verified                   |
| Stage 1 reviewed head (this preflight): `47ccfd8f388592c61236b6f9b6ba611a30727160`.                                                                                 | PR #130 head SHA.                                                                                                  | Verified                   |
| Stage 0 docs exist on `dev`.                                                                                                                                        | `docs/EMDASH_MIGRATION*.md`, `EMDASH_ARCHITECTURE.md`, `EMDASH_CONTENT_MODEL.md`, `EMDASH_ACCEPTANCE_CRITERIA.md`. | Verified                   |
| Default app remains static (`astro.config.mjs` has `output: 'static'`).                                                                                             | `astro.config.mjs`.                                                                                                | Verified                   |
| Existing deploy workflows are GitHub Pages/static + PR checks; no Cloudflare deploy workflow.                                                                       | `.github/workflows/static.yml`, `pr-check.yml`, `lighthouse.yml`, `link-checker.yml`.                              | Verified                   |
| Existing CI/deploy workflows target `main` (not `dev`); migration PRs target `dev`.                                                                                 | Workflow `on:` branches.                                                                                           | Verified (planning impact) |
| Stage 1 PoC config is isolated (`astro.poc.config.mjs`, `cloudflare.poc.config.ts`) and not wired into default build.                                               | Stage 1 branch/PR evidence.                                                                                        | Verified                   |
| Linux CI local workerd/miniflare runtime smoke PASS for Stage 1 PoC (build/runtime/CMS functional/security smoke/markdown negotiation).                             | Actions run [50591924047](https://github.com/leonism/astro-batavia/actions/runs/50591924047), SHA `47ccfd8`.       | Verified (CI emulation)    |
| Markdown negotiation contract in Worker runtime: `GET /poc` Accept markdown -> `200 text/markdown; charset=utf-8`, markdown body.                                   | Same run, `markdown-negotiation` gate.                                                                             | Verified (CI emulation)    |
| D1/R2/DO local bindings exercised by smoke (setup/content/R2 round-trip/DO websocket close 4403).                                                                   | Same run artifact/log evidence.                                                                                    | Verified (CI emulation)    |
| EmDash Cloudflare target needs Worker + D1 + R2 + DO binding + cron + nodejs_compat + worker entrypoint exports.                                                    | https://docs.emdashcms.com/deployment/cloudflare/ (checked 2026-12-20); EmDash template.                           | Verified (docs)            |
| EmDash docs state Cron Trigger runs scheduled publishing, plugin tasks, backups, and maintenance; scheduled publishing requires Cron Trigger + `scheduled` handler. | EmDash Cloudflare docs (checked 2026-12-20).                                                                       | Verified (docs text)       |
| Secrets must be runtime-managed; `EMDASH_ENCRYPTION_KEY` must be backed up; previews must not point at prod DB/bucket.                                              | EmDash Cloudflare docs (checked 2026-12-20).                                                                       | Verified (docs)            |
| Site import/export unsuitable for Workers Free (10ms CPU); may need Paid/higher CPU limit.                                                                          | EmDash Cloudflare docs (checked 2026-12-20).                                                                       | Verified (docs)            |
| Stage 1 PoC toolchain declared `cf@^1.1.0` and used `cloudflare.config.ts` (`cf/config`); no deploy executed.                                                       | Stage 1 branch package/config/workflow evidence.                                                                   | Verified                   |

## 2. Unverified assumptions (must not be treated as facts)

| Assumption                                                                                                                                  | Why unverified                                                                              | Risk                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Cloudflare account ownership is confirmed by the project owner.                                                                              | Owner confirmation on 2026-12-20; no credentials/resources in repo.                           | Confirmed; access still required for provisioning. |
| Workers Free plan is sufficient for every EmDash feature and migration operation.                                                           | Owner confirmed Free plan; EmDash site import/export is unsuitable on Free due to CPU/media hashing constraints. | False assumption; use a custom chunked importer and verify runtime limits. |
| Initial staging hostname is `workers.dev`; production domain/DNS are excluded.                                                              | Owner confirmation on 2026-12-20.                                                            | Confirmed for staging only.                       |
| GitHub environments/approvers available for protected staging/prod workflows.                                                               | Repo settings not visible from code.                                                        | Unsafe deployment controls.                      |
| D1/R2/DO availability and account limits sufficient.                                                                                        | No account access.                                                                          | Provisioning blocked mid-stage.                  |
| Astro v7 + `@astrojs/cloudflare` v15 + EmDash 1.8.0 compatible in real CF deployment (not only local emulation).                            | Only local emulation proven.                                                                | Runtime differences on real CF.                  |
| EmDash-documented "backups/maintenance" cron behavior is sufficient for D1/R2 disaster recovery.                                            | EmDash wording not equivalent to verified D1/R2 backup/restore capability; no restore test. | Data loss / false confidence.                    |
| D1 independent export/restore and R2 backup/copy mechanisms are available and operable on the Free plan.                                    | No implementation or restore drill yet; R2 versioning must not be assumed.                    | Unverified; blocks production readiness.         |
| `cf deploy --prebuilt --mode staging` works for this repo's final build output/config.                                                      | No real deploy/dry run.                                                                     | Staging deploy blocked or misconfigured.         |
| Current static-site behavior/redirects can be preserved under Worker SSR without regression.                                                | No staging parity test.                                                                     | SEO/URL/cache regressions.                       |
| Existing `npm run build` post-build scripts (sitemap/compress/generate-markdown) are compatible with server-output Worker deployment model. | Not evaluated in Stage 2A code.                                                             | Build/deploy mismatch.                           |

## 3. Remaining owner/operator inputs before Stage 2B

The account owner, initial Workers Free plan, `workers.dev` staging hostname, production DNS exclusion, synthetic-only staging policy, encryption-key/backup governance ownership, and RPO/RTO have been confirmed. The following implementation details remain:

1. **Resource naming and availability**: confirm proposed Worker/D1/R2 names are available; record resource IDs outside git after provisioning is authorized.
2. **Permissions**: identify least-privilege account/API permissions for staging-only resource creation, deployment, D1 export/restore, R2 copy, DO, and observability.
3. **Secrets process**: select the approved secret manager/escrow location and operational procedure. Do not provide secret values in repository issues or docs.
4. **GitHub deployment controls**: confirm environment names, required reviewers, and who can approve staging/prod workflows.
5. **Backup destination and retention**: choose a separate controlled backup destination, confirm retention/cost, and prove D1/R2 restore behavior.
6. **Observability**: choose logging/error reporting destination and alert contacts.
7. **Staging hostname details**: provision the `workers.dev` hostname only after explicit authorization, then verify TLS, routing, and admin access restrictions.

## 4. Cloudflare account / permission prerequisites

Minimum permissions needed (least privilege, separate staging/prod where possible):

- Workers Scripts: edit/deploy for target Worker.
- D1: create/read/write/export/restore for target DB (staging only for staging).
- R2: create/read/write/list for target bucket (staging only for staging).
- Durable Objects: manage DO bindings/classes for target Worker.
- Workers Routes/domains: only if custom domain used (separate approval).
- Secrets: put/list metadata as needed (no secret values in repo/logs).
- Observability/logs: read/tail for verification.

Do not use global account-admin tokens for CI if scoped tokens are available.

## 5. Resource / plan-limit verification checklist

Owner/implementer must confirm before provisioning:

- [x] Workers Free plan confirmed by owner. EmDash site import/export must not be relied on; custom importer required. Free-plan CPU/runtime limits must be validated with representative chunk sizes.
- [ ] D1 database limits/region requirements reviewed for expected content size.
- [ ] R2 bucket region/privacy/public access model decided.
- [ ] DO availability confirmed; `EmDashRoom` sqlite class acceptable.
- [ ] Cron trigger allowed and schedule approved (staging/prod may differ).
- [ ] Worker CPU/memory/request limits acceptable; `limits.cpuMs` need assessed.
- [ ] `nodejs_compat` and compatibility date (`2026-02-24` baseline from EmDash template/PoC; revalidate at implementation) accepted.
- [ ] Build/deploy toolchain accepted: `cf` CLI + `cloudflare.config.ts` mode-based config (no Wrangler/Pages mix). Exact pinned `cf` version and `--prebuilt` behavior verified by staging dry run.
- [x] Staging hostname choice confirmed: use `workers.dev`; actual hostname provisioning, TLS, and routing verification remain pending.
- [ ] D1 export/restore mechanism confirmed (native CF feature or managed process) and tested on staging.
- [ ] R2 backup/versioning/copy mechanism confirmed and tested on staging.
- [ ] D1+R2 restore consistency procedure approved.

## 6. Backup / recovery requirements (must be resolved before production)

- [x] Owner-approved RPO <= 24 hours and RTO <= 1 business day.
- [ ] D1 backup frequency/retention/monitoring implementation finalized; owner accountable for governance.
- [ ] R2 backup/copy frequency/retention/monitoring implementation finalized; owner accountable for governance.
- [ ] Backup encryption and access controls implemented and verified.
- [ ] Restore procedure documented and staging restore drill executed with evidence.
- [ ] Restored D1 records verified against available R2 objects.

## 7. Deployment safety checklist (pre-execution, future stage)

- [ ] PR #130 reviewed/decided (merge decision is owner choice; do not auto-merge).
- [ ] Staging resources created with dedicated names/IDs.
- [ ] Secrets created only in target environment.
- [ ] `EMDASH_ENCRYPTION_KEY` generated and backed up.
- [ ] First deploy pointed at staging resources only.
- [ ] Admin setup completed on staging; setup wizard not publicly exposed afterward.
- [ ] Draft/public isolation verified on real staging.
- [ ] Markdown negotiation verified on real staging.
- [ ] D1/R2/DO behavior verified on real staging.
- [ ] Rollback command/path tested or dry-run documented.

## 8. Staging readiness decision

**Decision: NOT READY for provisioning/execution (planning ready).**

Ready now:

- Stage 1 evidence recorded and separated from real-CF claims.
- Target architecture, isolation rules, naming/binding conventions documented.
- Deployment toolchain selected (`cf` + `cloudflare.config.ts`); staging command set proposed with explicit dry-run/verification gate.
- Owner-approved RPO/RTO recorded; independent D1/R2 backup mechanisms and restore drill remain implementation gates.

Blocked before provisioning:

- Staging resource IDs/names and least-privilege permissions are not yet verified.
- `workers.dev` staging route is confirmed, but no staging hostname/resource has been provisioned.
- Backup mechanisms, retention, encryption controls, monitoring, and restore evidence remain unverified.
- Encryption-key custody and backup/recovery governance are owner-accountable; operational automation still needs implementation.
- No authorized staging workflow/execution approval. Owner confirmation of the account/plan/domain is not provisioning authorization.
- No real Cloudflare staging validation or restore drill yet.

## 9. Stage 2A exit condition

Stage 2A is complete when these docs are reviewed and the owner supplies the missing external inputs above. Stage 2B (provisioning) may start only with explicit owner authorization.
