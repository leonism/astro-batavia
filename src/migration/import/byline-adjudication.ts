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
): Promise<AdjudicationLoadResult> {
  try {
    const raw = JSON.parse(await fs.readFile(filePath, 'utf8')) as unknown;
    const file = normalizeBylineAdjudicationFile(raw);
    return { file, path: filePath, diagnostics: [], validations: [] };
  } catch (err: any) {
    if (err?.code === 'ENOENT') {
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
          'Fix adjudication JSON format or remove invalid file.',
        ),
      ],
      validations: [],
    };
  }
}

export function validateBylineAdjudications(
  file: BylineAdjudicationFile | null,
  authors: NormalizedAuthor[],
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
