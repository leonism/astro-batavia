import fs from 'node:fs/promises';
import type { Diagnostic } from '../types.js';
import type { NormalizedAuthor } from '../types.js';
import { stableStringify } from '../utils.js';

export type AdjudicationStatus = 'pending' | 'approved' | 'rejected';

export interface BylineAdjudicationDecision {
  decisionId: string;
  conflictKind: string;
  sourcePath: string;
  sourceId: string;
  locale?: string;
  slug?: string;
  authorRef?: string;
  authorURL?: string | null;
  candidateSourceIds: string[];
  /** Proposed/approved target author profile sourceId. Null when pending/rejected/no target. */
  targetSourceId: string | null;
  /** Proposed/approved target byline slug. Null when pending/rejected/no target. */
  targetSlug: string | null;
  status: AdjudicationStatus;
  reviewer: string | null;
  rationale: string | null;
  evidenceRefs: string[];
  decidedAt: string | null;
}

export interface BylineAdjudicationFile {
  version: 1;
  stage: '3e2-byline-adjudication';
  generatedAt: 'deterministic';
  decisions: BylineAdjudicationDecision[];
}

export interface AdjudicationValidation {
  decision: BylineAdjudicationDecision;
  valid: boolean;
  applicable: boolean;
  diagnostics: Diagnostic[];
  normalizedTargetSourceId: string | null;
}

export interface AdjudicationLoadResult {
  file: BylineAdjudicationFile | null;
  path: string | null;
  diagnostics: Diagnostic[];
  validations: AdjudicationValidation[];
}

function extractAuthorUrlSlug(authorURL?: string | null): string | null {
  if (!authorURL) return null;
  let s = authorURL.trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    const parts = u.pathname.split('/').filter(Boolean);
    s = parts.length ? parts[parts.length - 1] : '';
  } catch {
    const parts = s.split('/').filter(Boolean);
    s = parts.length ? parts[parts.length - 1] : '';
  }
  return s ? s.trim() : null;
}
function diag(
  sourcePath: string,
  construct: string,
  severity: 'warning' | 'error',
  reason: string,
  remediation: string,
): Diagnostic {
  return { sourcePath, construct, severity, reason, remediation };
}

export function emptyBylineAdjudicationFile(): BylineAdjudicationFile {
  return {
    version: 1,
    stage: '3e2-byline-adjudication',
    generatedAt: 'deterministic',
    decisions: [],
  };
}

export function normalizeBylineAdjudicationFile(input: unknown): BylineAdjudicationFile {
  const raw = (input ?? {}) as Partial<BylineAdjudicationFile>;
  const decisions = Array.isArray(raw.decisions) ? raw.decisions : [];
  return {
    version: 1,
    stage: '3e2-byline-adjudication',
    generatedAt: 'deterministic',
    decisions: decisions
      .map((d: any) => ({
        decisionId: String(d?.decisionId ?? ''),
        conflictKind: String(d?.conflictKind ?? ''),
        sourcePath: String(d?.sourcePath ?? ''),
        sourceId: String(d?.sourceId ?? ''),
        locale: d?.locale ?? undefined,
        slug: d?.slug ?? undefined,
        authorRef: d?.authorRef ?? undefined,
        authorURL: d?.authorURL ?? null,
        candidateSourceIds: Array.isArray(d?.candidateSourceIds)
          ? d.candidateSourceIds.map(String).sort()
          : [],
        targetSourceId: d?.targetSourceId ?? null,
        targetSlug: d?.targetSlug ?? null,
        status:
          d?.status === 'approved' || d?.status === 'rejected' || d?.status === 'pending'
            ? d.status
            : 'pending',
        reviewer: d?.reviewer ?? null,
        rationale: d?.rationale ?? null,
        evidenceRefs: Array.isArray(d?.evidenceRefs) ? d.evidenceRefs.map(String).sort() : [],
        decidedAt: d?.decidedAt ?? null,
      }))
      .sort((a, b) =>
        (a.sourcePath + a.sourceId + a.decisionId).localeCompare(
          b.sourcePath + b.sourceId + b.decisionId,
        ),
      ),
  };
}

export async function loadBylineAdjudicationFile(
  filePath: string,
  opts?: { required?: boolean },
): Promise<AdjudicationLoadResult> {
  try {
    const raw = JSON.parse(await fs.readFile(filePath, 'utf8')) as unknown;
    const file = normalizeBylineAdjudicationFile(raw);
    return { file, path: filePath, diagnostics: [], validations: [] };
  } catch (err: any) {
    if (err?.code === 'ENOENT') {
      if (opts?.required) {
        return {
          file: null,
          path: filePath,
          diagnostics: [
            diag(
              filePath,
              'byline-adjudication-input',
              'error',
              `Byline adjudication file not found: ${filePath}`,
              'Provide an existing adjudication file path or omit --byline-adjudication to use default behavior.',
            ),
          ],
          validations: [],
        };
      }
      return { file: null, path: null, diagnostics: [], validations: [] };
    }
    return {
      file: null,
      path: filePath,
      diagnostics: [
        diag(
          filePath,
          'byline-adjudication-input',
          'error',
          `Failed to read/parse byline adjudication file: ${String(err?.message ?? err)}`,
          'Fix adjudication JSON format or file access; invalid adjudication input fails closed.',
        ),
      ],
      validations: [],
    };
  }
}

export interface AdjudicationPostEvidence {
  sourceId: string;
  sourcePath: string;
  locale: string;
  slug: string;
  authorRef?: string;
  authorURL?: string;
}

export interface AdjudicationRefEvidence {
  sourceId: string;
  sourcePath: string;
  locale: string;
  slug: string;
  authorRef: string;
  authorURL?: string;
  candidateSourceIds: string[];
  resolutionStatus: string;
}

export function validateBylineAdjudications(
  file: BylineAdjudicationFile | null,
  authors: NormalizedAuthor[],
  posts?: AdjudicationPostEvidence[],
  postRefs?: AdjudicationRefEvidence[],
): AdjudicationValidation[] {
  if (!file) return [];
  const known = new Map(authors.map((a) => [a.sourceId, a]));
  const seen = new Set<string>();
  return file.decisions.map((decision) => {
    const diagnostics: Diagnostic[] = [];
    const key = `${decision.sourcePath}::${decision.sourceId}::${decision.conflictKind}`;
    if (!decision.decisionId)
      diagnostics.push(
        diag(
          decision.sourcePath || '(adjudication)',
          'byline-adjudication-invalid',
          'error',
          'Adjudication decision missing decisionId.',
          'Provide stable decisionId.',
        ),
      );
    if (!decision.sourcePath || !decision.sourceId)
      diagnostics.push(
        diag(
          decision.sourcePath || '(adjudication)',
          'byline-adjudication-invalid',
          'error',
          `Adjudication ${decision.decisionId || '(unknown)'} missing sourcePath/sourceId.`,
          'Identify the affected source record explicitly.',
        ),
      );
    if (!decision.conflictKind)
      diagnostics.push(
        diag(
          decision.sourcePath || '(adjudication)',
          'byline-adjudication-invalid',
          'error',
          `Adjudication ${decision.decisionId} missing conflictKind.`,
          'Specify conflict kind.',
        ),
      );
    if (seen.has(key))
      diagnostics.push(
        diag(
          decision.sourcePath || '(adjudication)',
          'byline-adjudication-contradictory',
          'error',
          `Contradictory/duplicate adjudication for ${key}.`,
          'Keep one explicit decision per affected conflict record.',
        ),
      );
    seen.add(key);

    let normalizedTargetSourceId: string | null = decision.targetSourceId;
    if (decision.targetSourceId && !known.has(decision.targetSourceId)) {
      diagnostics.push(
        diag(
          decision.sourcePath || '(adjudication)',
          'byline-adjudication-invalid',
          'error',
          `Adjudication ${decision.decisionId} references nonexistent author profile ${decision.targetSourceId}.`,
          'Use an existing author profile sourceId or leave pending.',
        ),
      );
      normalizedTargetSourceId = null;
    }
    if (decision.targetSlug) {
      const bySlug = authors.find((a) => a.slug === decision.targetSlug);
      if (!bySlug)
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} references nonexistent target slug ${decision.targetSlug}.`,
            'Use an existing author slug.',
          ),
        );
      if (bySlug && decision.targetSourceId && bySlug.sourceId !== decision.targetSourceId) {
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-contradictory',
            'error',
            `Adjudication ${decision.decisionId} targetSlug/targetSourceId mismatch (${decision.targetSlug} != ${decision.targetSourceId}).`,
            'Make target slug and sourceId refer to same existing profile.',
          ),
        );
      }
    }
    if (decision.status === 'approved') {
      if (!decision.targetSourceId)
        diagnostics.push(
          diag(
            decision.sourcePath,
            'byline-adjudication-invalid',
            'error',
            `Approved adjudication ${decision.decisionId} missing targetSourceId.`,
            'Approved decision must name explicit existing target profile.',
          ),
        );
      if (!decision.reviewer || !decision.reviewer.trim())
        diagnostics.push(
          diag(
            decision.sourcePath,
            'byline-adjudication-invalid',
            'error',
            `Approved adjudication ${decision.decisionId} missing reviewer.`,
            'Provide reviewer identity.',
          ),
        );
      if (!decision.rationale || !decision.rationale.trim())
        diagnostics.push(
          diag(
            decision.sourcePath,
            'byline-adjudication-invalid',
            'error',
            `Approved adjudication ${decision.decisionId} missing rationale.`,
            'Provide rationale for approval.',
          ),
        );
      if (!decision.evidenceRefs || decision.evidenceRefs.length === 0)
        diagnostics.push(
          diag(
            decision.sourcePath,
            'byline-adjudication-invalid',
            'error',
            `Approved adjudication ${decision.decisionId} missing evidenceRefs.`,
            'Provide evidence references.',
          ),
        );
    }
    if (decision.status === 'rejected') {
      if (!decision.reviewer || !decision.reviewer.trim())
        diagnostics.push(
          diag(
            decision.sourcePath,
            'byline-adjudication-invalid',
            'error',
            `Rejected adjudication ${decision.decisionId} missing reviewer.`,
            'Provide reviewer identity.',
          ),
        );
      if (!decision.rationale || !decision.rationale.trim())
        diagnostics.push(
          diag(
            decision.sourcePath,
            'byline-adjudication-invalid',
            'error',
            `Rejected adjudication ${decision.decisionId} missing rationale.`,
            'Provide rationale for rejection.',
          ),
        );
    }
    if (decision.status === 'pending') {
      // pending allowed without reviewer/rationale; remains blocked by conflict.
      if (
        decision.targetSourceId ||
        decision.targetSlug ||
        decision.reviewer ||
        decision.rationale ||
        decision.decidedAt
      ) {
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'warning',
            `Pending adjudication ${decision.decisionId} contains decision fields; keep pending decisions neutral.`,
            'Remove decision fields or set status explicitly with reviewer/rationale/evidence.',
          ),
        );
      }
    }

    // Validate against actual source evidence (fail closed on mismatch/stale evidence).
    const post = posts?.find((p) => p.sourceId === decision.sourceId);
    const ref = postRefs?.find((r) => r.sourceId === decision.sourceId);
    if (posts && !post) {
      diagnostics.push(
        diag(
          decision.sourcePath || '(adjudication)',
          'byline-adjudication-invalid',
          'error',
          `Adjudication ${decision.decisionId} references missing affected post ${decision.sourceId}.`,
          'Refresh adjudication against current source evidence.',
        ),
      );
    }
    if (post) {
      if (decision.sourcePath !== post.sourcePath)
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} sourcePath mismatch (expected ${post.sourcePath}).`,
            'Refresh adjudication against current source evidence.',
          ),
        );
      if (decision.locale && decision.locale !== post.locale)
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} locale mismatch (expected ${post.locale}).`,
            'Refresh adjudication against current source evidence.',
          ),
        );
      if (decision.slug && decision.slug !== post.slug)
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} slug mismatch (expected ${post.slug}).`,
            'Refresh adjudication against current source evidence.',
          ),
        );
      if (decision.authorRef && decision.authorRef !== post.authorRef)
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} authorRef mismatch (expected ${post.authorRef ?? 'n/a'}).`,
            'Refresh adjudication against current source evidence.',
          ),
        );
      if (decision.authorURL) {
        const actual = post.authorURL;
        const actualSlug = extractAuthorUrlSlug(actual);
        const ok =
          decision.authorURL === actual || (!!actualSlug && decision.authorURL === actualSlug);
        if (!ok)
          diagnostics.push(
            diag(
              decision.sourcePath || '(adjudication)',
              'byline-adjudication-invalid',
              'error',
              `Adjudication ${decision.decisionId} authorURL mismatch (expected ${post.authorURL ?? 'n/a'}).`,
              'Refresh adjudication against current source evidence.',
            ),
          );
      }
    }
    if (postRefs && !ref) {
      diagnostics.push(
        diag(
          decision.sourcePath || '(adjudication)',
          'byline-adjudication-invalid',
          'error',
          `Adjudication ${decision.decisionId} has no matching byline resolver evidence for ${decision.sourceId}.`,
          'Refresh adjudication against current byline resolution evidence.',
        ),
      );
    }
    if (ref) {
      const expectedCandidates = [...(ref.candidateSourceIds ?? [])].sort();
      const givenCandidates = [...(decision.candidateSourceIds ?? [])].sort();
      if (JSON.stringify(expectedCandidates) !== JSON.stringify(givenCandidates)) {
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} candidateSourceIds mismatch current resolver evidence.`,
            'Refresh adjudication against current byline resolution evidence.',
          ),
        );
      }
      if (decision.authorRef && decision.authorRef !== ref.authorRef) {
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} authorRef mismatch resolver evidence (${ref.authorRef}).`,
            'Refresh adjudication against current source evidence.',
          ),
        );
      }
      if (decision.authorURL) {
        const actual = ref.authorURL;
        const actualSlug = extractAuthorUrlSlug(actual);
        const ok =
          decision.authorURL === actual || (!!actualSlug && decision.authorURL === actualSlug);
        if (!ok)
          diagnostics.push(
            diag(
              decision.sourcePath || '(adjudication)',
              'byline-adjudication-invalid',
              'error',
              `Adjudication ${decision.decisionId} authorURL mismatch resolver evidence (${ref.authorURL ?? 'n/a'}).`,
              'Refresh adjudication against current source evidence.',
            ),
          );
      }
      if (normalizedTargetSourceId && !ref.candidateSourceIds.includes(normalizedTargetSourceId)) {
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} target ${normalizedTargetSourceId} is not a current resolver candidate for the affected record.`,
            'Do not substitute or guess author identity; use an evidenced candidate only.',
          ),
        );
        normalizedTargetSourceId = null;
      }
    }
    if (normalizedTargetSourceId) {
      const target = known.get(normalizedTargetSourceId);
      if (!target || !/^[a-z][a-z0-9-]*$/.test(target.slug)) {
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} target profile is invalid for byline mapping.`,
            'Use an existing valid author profile.',
          ),
        );
        normalizedTargetSourceId = null;
      }
    }

    const valid = diagnostics.filter((d) => d.severity === 'error').length === 0;
    const applicable = valid && decision.status === 'approved' && !!normalizedTargetSourceId;
    return { decision, valid, applicable, diagnostics, normalizedTargetSourceId };
  });
}

export function renderBylineAdjudicationMd(
  file: BylineAdjudicationFile,
  validations: AdjudicationValidation[],
): string {
  const lines: string[] = [];
  lines.push('# EmDash Stage 3E-2 Byline Adjudication', '');
  lines.push(`- Generated: ${file.generatedAt}`);
  lines.push(`- Decisions: ${file.decisions.length}`);
  lines.push('- Default status: pending (no inference).');
  lines.push('');
  for (const v of validations) {
    const d = v.decision;
    lines.push(`## ${d.decisionId}`);
    lines.push(`- Status: ${d.status}`);
    lines.push(`- Record: ${d.sourceId} (${d.sourcePath})`);
    lines.push(`- Conflict: ${d.conflictKind}`);
    lines.push(`- Author ref: ${d.authorRef ?? 'n/a'} / authorURL: ${d.authorURL ?? 'n/a'}`);
    lines.push(`- Candidates: ${d.candidateSourceIds.join(', ') || 'none'}`);
    lines.push(`- Target: ${d.targetSourceId ?? 'none'} (${d.targetSlug ?? 'no-slug'})`);
    lines.push(`- Reviewer: ${d.reviewer ?? 'none'}`);
    lines.push(`- Rationale: ${d.rationale ?? 'none'}`);
    lines.push(`- Evidence: ${d.evidenceRefs.join(', ') || 'none'}`);
    lines.push(`- Valid: ${v.valid}; applicable: ${v.applicable}`);
    for (const issue of v.diagnostics)
      lines.push(`- ${issue.severity.toUpperCase()}: ${issue.reason}`);
    lines.push('');
  }
  return lines.join('\n');
}

export function serializeBylineAdjudication(file: BylineAdjudicationFile): string {
  return stableStringify(file) + '\n';
}
