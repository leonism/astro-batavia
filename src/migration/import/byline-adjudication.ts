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

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function nonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function asNullableString(v: unknown): string | null | undefined {
  if (v === null) return null;
  if (typeof v === 'string') return v;
  return undefined;
}

function parseDecision(
  raw: unknown,
  index: number,
): { decision?: BylineAdjudicationDecision; diagnostics: Diagnostic[] } {
  const path = `(adjudication).decisions[${index}]`;
  const diagnostics: Diagnostic[] = [];
  if (!isObject(raw)) {
    diagnostics.push(
      diag(
        path,
        'byline-adjudication-input',
        'error',
        `Decision at index ${index} must be an object.`,
        'Fix adjudication JSON schema; invalid adjudication input fails closed.',
      ),
    );
    return { diagnostics };
  }
  const d = raw as Record<string, unknown>;
  const status = d.status;
  if (status !== 'pending' && status !== 'approved' && status !== 'rejected') {
    diagnostics.push(
      diag(
        nonEmptyString(d.sourcePath) ? d.sourcePath : path,
        'byline-adjudication-invalid',
        'error',
        `Decision ${String(d.decisionId ?? index)} has unsupported status ${JSON.stringify(status)}.`,
        'Use pending, approved, or rejected only.',
      ),
    );
  }
  for (const field of [
    'decisionId',
    'conflictKind',
    'sourcePath',
    'sourceId',
    'locale',
    'slug',
    'authorRef',
  ] as const) {
    if (!nonEmptyString(d[field])) {
      diagnostics.push(
        diag(
          nonEmptyString(d.sourcePath) ? d.sourcePath : path,
          'byline-adjudication-invalid',
          'error',
          `Decision ${String(d.decisionId ?? index)} missing/invalid required field "${field}".`,
          'Provide explicit non-empty evidence fields.',
        ),
      );
    }
  }
  if (!nonEmptyString(d.authorURL)) {
    diagnostics.push(
      diag(
        nonEmptyString(d.sourcePath) ? d.sourcePath : path,
        'byline-adjudication-invalid',
        'error',
        `Decision ${String(d.decisionId ?? index)} missing/invalid required field "authorURL".`,
        'Provide explicit authorURL evidence (slug or full URL).',
      ),
    );
  }
  if (
    !Array.isArray(d.candidateSourceIds) ||
    d.candidateSourceIds.some((v) => !nonEmptyString(v))
  ) {
    diagnostics.push(
      diag(
        nonEmptyString(d.sourcePath) ? d.sourcePath : path,
        'byline-adjudication-invalid',
        'error',
        `Decision ${String(d.decisionId ?? index)} has invalid candidateSourceIds.`,
        'Provide candidateSourceIds as non-empty strings.',
      ),
    );
  }
  const targetSourceId = asNullableString(d.targetSourceId);
  const targetSlug = asNullableString(d.targetSlug);
  if (targetSourceId === undefined)
    diagnostics.push(
      diag(
        nonEmptyString(d.sourcePath) ? d.sourcePath : path,
        'byline-adjudication-invalid',
        'error',
        `Decision ${String(d.decisionId ?? index)} has invalid targetSourceId type.`,
        'Use string or null.',
      ),
    );
  if (targetSlug === undefined)
    diagnostics.push(
      diag(
        nonEmptyString(d.sourcePath) ? d.sourcePath : path,
        'byline-adjudication-invalid',
        'error',
        `Decision ${String(d.decisionId ?? index)} has invalid targetSlug type.`,
        'Use string or null.',
      ),
    );
  const reviewer = asNullableString(d.reviewer);
  const rationale = asNullableString(d.rationale);
  const decidedAt = asNullableString(d.decidedAt);
  if (reviewer === undefined)
    diagnostics.push(
      diag(
        nonEmptyString(d.sourcePath) ? d.sourcePath : path,
        'byline-adjudication-invalid',
        'error',
        `Decision ${String(d.decisionId ?? index)} has invalid reviewer type.`,
        'Use string or null.',
      ),
    );
  if (rationale === undefined)
    diagnostics.push(
      diag(
        nonEmptyString(d.sourcePath) ? d.sourcePath : path,
        'byline-adjudication-invalid',
        'error',
        `Decision ${String(d.decisionId ?? index)} has invalid rationale type.`,
        'Use string or null.',
      ),
    );
  if (decidedAt === undefined)
    diagnostics.push(
      diag(
        nonEmptyString(d.sourcePath) ? d.sourcePath : path,
        'byline-adjudication-invalid',
        'error',
        `Decision ${String(d.decisionId ?? index)} has invalid decidedAt type.`,
        'Use string or null.',
      ),
    );
  if (!Array.isArray(d.evidenceRefs) || d.evidenceRefs.some((v) => !nonEmptyString(v))) {
    diagnostics.push(
      diag(
        nonEmptyString(d.sourcePath) ? d.sourcePath : path,
        'byline-adjudication-invalid',
        'error',
        `Decision ${String(d.decisionId ?? index)} has invalid evidenceRefs.`,
        'Provide evidenceRefs as strings.',
      ),
    );
  }

  // Still return a normalized decision for reporting when possible.
  const decision: BylineAdjudicationDecision = {
    decisionId: String(d.decisionId ?? ''),
    conflictKind: String(d.conflictKind ?? ''),
    sourcePath: String(d.sourcePath ?? ''),
    sourceId: String(d.sourceId ?? ''),
    locale: typeof d.locale === 'string' ? d.locale : undefined,
    slug: typeof d.slug === 'string' ? d.slug : undefined,
    authorRef: typeof d.authorRef === 'string' ? d.authorRef : undefined,
    authorURL:
      typeof d.authorURL === 'string' ? d.authorURL : d.authorURL === null ? null : undefined,
    candidateSourceIds: Array.isArray(d.candidateSourceIds)
      ? d.candidateSourceIds
          .filter((v): v is string => typeof v === 'string')
          .map(String)
          .sort()
      : [],
    targetSourceId: targetSourceId === undefined ? null : targetSourceId,
    targetSlug: targetSlug === undefined ? null : targetSlug,
    status:
      status === 'approved' || status === 'rejected' || status === 'pending' ? status : 'pending',
    reviewer: reviewer === undefined ? null : reviewer,
    rationale: rationale === undefined ? null : rationale,
    evidenceRefs: Array.isArray(d.evidenceRefs)
      ? d.evidenceRefs
          .filter((v): v is string => typeof v === 'string')
          .map(String)
          .sort()
      : [],
    decidedAt: decidedAt === undefined ? null : decidedAt,
  };
  return { decision, diagnostics };
}

/** Strict parse: invalid schema/status/types => diagnostics; no silent coercion. */
export function normalizeBylineAdjudicationFile(input: unknown): BylineAdjudicationFile {
  const parsed = parseBylineAdjudicationFile(input);
  if (!parsed.file) {
    // Preserve API shape for callers; validation/load will surface diagnostics.
    return emptyBylineAdjudicationFile();
  }
  return parsed.file;
}

export function parseBylineAdjudicationFile(input: unknown): {
  file: BylineAdjudicationFile | null;
  diagnostics: Diagnostic[];
} {
  const diagnostics: Diagnostic[] = [];
  if (!isObject(input)) {
    diagnostics.push(
      diag(
        '(adjudication)',
        'byline-adjudication-input',
        'error',
        'Byline adjudication JSON root must be an object.',
        'Fix adjudication JSON schema; invalid adjudication input fails closed.',
      ),
    );
    return { file: null, diagnostics };
  }
  const raw = input as Record<string, unknown>;
  if (raw.version !== 1)
    diagnostics.push(
      diag(
        '(adjudication)',
        'byline-adjudication-input',
        'error',
        `Invalid adjudication version ${JSON.stringify(raw.version)}.`,
        'Use version 1.',
      ),
    );
  if (raw.stage !== '3e2-byline-adjudication')
    diagnostics.push(
      diag(
        '(adjudication)',
        'byline-adjudication-input',
        'error',
        `Invalid adjudication stage ${JSON.stringify(raw.stage)}.`,
        'Use stage "3e2-byline-adjudication".',
      ),
    );
  if (raw.generatedAt !== 'deterministic')
    diagnostics.push(
      diag(
        '(adjudication)',
        'byline-adjudication-input',
        'error',
        `Invalid adjudication generatedAt ${JSON.stringify(raw.generatedAt)}.`,
        'Use generatedAt "deterministic".',
      ),
    );
  if (!Array.isArray(raw.decisions)) {
    diagnostics.push(
      diag(
        '(adjudication)',
        'byline-adjudication-input',
        'error',
        'Byline adjudication "decisions" must be an array.',
        'Fix adjudication JSON schema; invalid adjudication input fails closed.',
      ),
    );
    return { file: null, diagnostics };
  }
  const decisions: BylineAdjudicationDecision[] = [];
  for (let i = 0; i < raw.decisions.length; i++) {
    const parsed = parseDecision(raw.decisions[i], i);
    diagnostics.push(...parsed.diagnostics);
    if (parsed.decision) decisions.push(parsed.decision);
  }
  decisions.sort((a, b) =>
    (a.sourcePath + a.sourceId + a.decisionId).localeCompare(
      b.sourcePath + b.sourceId + b.decisionId,
    ),
  );
  const hasFatal = diagnostics.some((d) => d.severity === 'error');
  const file: BylineAdjudicationFile = {
    version: 1,
    stage: '3e2-byline-adjudication',
    generatedAt: 'deterministic',
    decisions,
  };
  return { file: hasFatal ? null : file, diagnostics };
}

export async function loadBylineAdjudicationFile(
  filePath: string,
  opts?: { required?: boolean },
): Promise<AdjudicationLoadResult> {
  try {
    const raw = JSON.parse(await fs.readFile(filePath, 'utf8')) as unknown;
    const parsed = parseBylineAdjudicationFile(raw);
    return { file: parsed.file, path: filePath, diagnostics: parsed.diagnostics, validations: [] };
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
    for (const field of ['locale', 'slug', 'authorRef', 'authorURL'] as const) {
      const v = (decision as any)[field];
      if (typeof v !== 'string' || v.trim().length === 0) {
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId || '(unknown)'} missing/invalid required evidence field "${field}".`,
            'Provide explicit non-empty evidence fields; stale/omitted evidence must not resolve.',
          ),
        );
      }
    }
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
    const targetIdPresent =
      typeof decision.targetSourceId === 'string' && decision.targetSourceId.trim().length > 0;
    const targetSlugPresent =
      typeof decision.targetSlug === 'string' && decision.targetSlug.trim().length > 0;
    if (
      (decision.targetSourceId !== null && !targetIdPresent) ||
      (decision.targetSlug !== null && !targetSlugPresent)
    ) {
      diagnostics.push(
        diag(
          decision.sourcePath || '(adjudication)',
          'byline-adjudication-invalid',
          'error',
          `Adjudication ${decision.decisionId} has empty target identifier/slug.`,
          'Use null or an existing target sourceId/slug pair.',
        ),
      );
      normalizedTargetSourceId = null;
    }
    const byId = targetIdPresent ? known.get(decision.targetSourceId as string) : undefined;
    const bySlug = targetSlugPresent
      ? authors.find((a) => a.slug === decision.targetSlug)
      : undefined;
    if (targetIdPresent && !byId) {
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
    if (targetSlugPresent && !bySlug) {
      diagnostics.push(
        diag(
          decision.sourcePath || '(adjudication)',
          'byline-adjudication-invalid',
          'error',
          `Adjudication ${decision.decisionId} references nonexistent target slug ${decision.targetSlug}.`,
          'Use an existing author slug.',
        ),
      );
    }
    if (targetIdPresent || targetSlugPresent) {
      if (!(targetIdPresent && targetSlugPresent)) {
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} must provide targetSourceId and targetSlug together.`,
            'Set both target fields to the same existing author profile, or both null.',
          ),
        );
        normalizedTargetSourceId = null;
      } else if (!byId || !bySlug || byId.sourceId !== bySlug.sourceId) {
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-contradictory',
            'error',
            `Adjudication ${decision.decisionId} targetSlug/targetSourceId mismatch (${decision.targetSlug} != ${decision.targetSourceId}).`,
            'Make target slug and sourceId refer to same existing profile.',
          ),
        );
        normalizedTargetSourceId = null;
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
      if (typeof decision.locale === 'string' && decision.locale !== post.locale)
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} locale mismatch (expected ${post.locale}).`,
            'Refresh adjudication against current source evidence.',
          ),
        );
      if (typeof decision.slug === 'string' && decision.slug !== post.slug)
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} slug mismatch (expected ${post.slug}).`,
            'Refresh adjudication against current source evidence.',
          ),
        );
      if (typeof decision.authorRef === 'string' && decision.authorRef !== post.authorRef)
        diagnostics.push(
          diag(
            decision.sourcePath || '(adjudication)',
            'byline-adjudication-invalid',
            'error',
            `Adjudication ${decision.decisionId} authorRef mismatch (expected ${post.authorRef ?? 'n/a'}).`,
            'Refresh adjudication against current source evidence.',
          ),
        );
      if (typeof decision.authorURL === 'string' && decision.authorURL.trim().length > 0) {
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
      const postAuthorRefMismatch = !!(
        post &&
        typeof decision.authorRef === 'string' &&
        decision.authorRef !== post.authorRef
      );
      if (
        typeof decision.authorRef === 'string' &&
        decision.authorRef !== ref.authorRef &&
        !postAuthorRefMismatch
      ) {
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
      if (typeof decision.authorURL === 'string' && decision.authorURL.trim().length > 0) {
        const actual = ref.authorURL;
        const actualSlug = extractAuthorUrlSlug(actual);
        const ok =
          decision.authorURL === actual || (!!actualSlug && decision.authorURL === actualSlug);
        const postAuthorUrlMismatch = !!(
          post &&
          typeof decision.authorURL === 'string' &&
          (() => {
            const pa = post.authorURL;
            const ps = extractAuthorUrlSlug(pa);
            return !(decision.authorURL === pa || (!!ps && decision.authorURL === ps));
          })()
        );
        if (!ok && !postAuthorUrlMismatch)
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
