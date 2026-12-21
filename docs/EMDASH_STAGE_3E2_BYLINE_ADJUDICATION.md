# EmDash Stage 3E-2 Byline Adjudication Workflow

## Purpose

Offline, deterministic, evidence-based workflow for resolving remaining byline identity conflicts without inventing author identities or editing source MD/MDX.

## Input (default)

- `src/migration/adjudication/byline-adjudication.json`
- Optional CLI override: `--byline-adjudication <path>` (migration/import dry-run scripts)

## Decision schema

Each decision:

- `decisionId` (stable), `conflictKind`
- affected record: `sourcePath`, `sourceId`, `locale`, `slug`
- original evidence: `authorRef`, `authorURL`, `candidateSourceIds`
- proposed/approved target: `targetSourceId`, `targetSlug` (must reference existing author profile)
- `status`: `pending` | `approved` | `rejected` (default `pending`)
- `reviewer`, `rationale`, `evidenceRefs[]`, `decidedAt`

## Rules

- No inference from matching names/URLs/slugs/translations. Pending by default.
- `approved` requires existing target profile, reviewer, rationale, and evidence refs.
- `rejected` requires reviewer and rationale.
- Invalid/contradictory decisions are reported and not applied.
- Approved decisions apply only to the explicitly affected record and only when explicit + valid.
- Rejected/pending decisions remain in report; conflicts remain blocked where appropriate.

## Current default (real conflict)

Three pending decisions for `future-of-artificial-intelligence` (`en/es/ja`):

- `authorURL` slug: `dr-michael-rodriguez`
- candidate profile: `author:michael-rodriguez` (`michael-rodriguez`)
  No decision pre-approved.

## Outputs (when adjudication file loaded)

- `byline-adjudication.json` (normalized input copy)
- `byline-adjudication-report.md` (status/validity/applicability)

## Safety

Offline/read-only. No remote EmDash/D1/R2/Cloudflare writes. No source content edits.
