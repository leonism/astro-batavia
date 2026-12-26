import { createHash } from 'node:crypto';
import type { Diagnostic } from './types.js';
import type { ImportPlan, ImportReport } from './import/types.js';
import type { BylineResolutionReport } from './import/byline.js';
import type { MediaInventoryReport } from './media.js';
import type { TaxonomyResolutionReport } from './taxonomy.js';
import type { TranslationResolutionReport } from './translation.js';

export type ReadinessState = 'ready' | 'blocked' | 'requires-editorial-review' | 'excluded';
export type ResolutionKind = 'automatic' | 'editorial' | 'technical' | 'editorial-or-technical';
export type ExceptionScope = 'record' | 'translation-candidate' | 'file';

export interface AffectedRecordRef {
  sourceId: string;
  sourcePath: string;
  contentType?: 'post' | 'author';
  locale?: string;
  slug?: string;
}

export interface ReadinessException {
  exceptionId: string;
  scope: ExceptionScope;
  /** Content source ID for record-scope exceptions; omitted for group-scope exceptions. */
  sourceId?: string;
  sourcePath: string;
  contentType?: 'post' | 'author';
  locale?: string;
  slug?: string;
  /** For group-scope exceptions (e.g. translation candidates). */
  candidateId?: string;
  affectedRecords?: AffectedRecordRef[];
  category: string;
  severity: 'error' | 'warning' | 'info';
  construct: string;
  originalDiagnostic: Diagnostic;
  explanation: string;
  requiredAction: string;
  resolutionKind: ResolutionKind;
  status: 'open';
  /** Blocks standalone content import/readiness for the affected record(s). */
  blocksReadiness: boolean;
  blocksContentReadiness: boolean;
  /** Blocks translation relationship/linkage only (content may still be importable standalone). */
  blocksTranslationRelationship: boolean;
  requiresEditorialReview: boolean;
  editorialApprovalStatus: 'pending' | 'not-required';
  dependencies: string[];
  evidenceRefs: string[];
}

export interface RecordReadiness {
  sourceId: string;
  sourcePath: string;
  contentType: 'post' | 'author';
  locale?: string;
  slug?: string;
  eligibility: 'eligible' | 'excluded' | 'unsupported';
  /** Standalone content readiness (does not imply translation linkage is ready). */
  readiness: ReadinessState;
  contentReadiness: ReadinessState;
  translationRelationshipReadiness:
    'not-applicable' | 'ready' | 'blocked' | 'requires-editorial-review';
  editorialApprovalStatus: 'pending' | 'not-required';
  reasons: string[];
  blockingExceptionIds: string[];
  editorialExceptionIds: string[];
  warningExceptionIds: string[];
  relatedGroupExceptionIds: string[];
  dependencyIds: string[];
}

export interface MigrationReadinessReport {
  version: 1;
  generatedAt: 'deterministic';
  stage: '3e1-readiness-gate';
  inputs: {
    importReportTotals: ImportReport['totals'];
    bylineTotals: BylineResolutionReport['totals'];
    taxonomyTotals: TaxonomyResolutionReport['totals'];
    translationTotals: TranslationResolutionReport['totals'];
    mediaTotals: MediaInventoryReport['totals'];
  };
  severityPolicy: string[];
  totals: {
    recordsAssessed: number;
    byReadiness: Record<ReadinessState, number>;
    byContentReadiness: Record<ReadinessState, number>;
    byTranslationRelationshipReadiness: Record<string, number>;
    byLocale: Record<string, number>;
    exceptions: number;
    exceptionsByCategory: Record<string, number>;
    exceptionsBySeverity: Record<string, number>;
    exceptionsByResolutionKind: Record<string, number>;
    automaticResolution: number;
    manualResolution: number;
    unresolvedDiagnosticsBefore: number;
    unresolvedDiagnosticsAfter: number;
    diagnosticsPreserved: number;
  };
  records: RecordReadiness[];
  recommendedOrder: string[];
}

export interface MigrationExceptionRegistry {
  version: 1;
  generatedAt: 'deterministic';
  stage: '3e1-readiness-gate';
  totals: MigrationReadinessReport['totals'];
  exceptions: ReadinessException[];
}

export interface ReadinessResult {
  report: MigrationReadinessReport;
  registry: MigrationExceptionRegistry;
}

function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function stableId(parts: string[]): string {
  return `exc:${sha256(parts.join('|')).slice(0, 16)}`;
}

function diagnosticIdentity(d: Diagnostic): string {
  return JSON.stringify([
    d.sourcePath,
    d.locale,
    d.slug,
    d.construct,
    d.severity,
    d.reason,
    d.remediation,
  ]);
}

type Rule = {
  blocksReadiness: boolean;
  requiresEditorialReview: boolean;
  resolutionKind: ResolutionKind;
  explanation: string;
  requiredAction: string;
  dependencies?: string[];
};

const RULES: Record<string, Rule> = {
  'intermediate-nodes': {
    blocksReadiness: true,
    requiresEditorialReview: false,
    resolutionKind: 'technical',
    explanation:
      'Record contains intermediate/unverified conversion nodes; payload is not safe to import.',
    requiredAction:
      'Resolve conversion to verified EmDash schema nodes, then regenerate migration artifacts.',
  },
  authorRef: {
    blocksReadiness: true,
    requiresEditorialReview: true,
    resolutionKind: 'editorial',
    explanation:
      'Author reference cannot be safely resolved to a single byline profile; importing would guess identity.',
    requiredAction:
      'Make an explicit editorial identity decision, update mapping evidence, then re-run dry-run.',
    dependencies: ['byline-resolution'],
  },
  'translation-collision': {
    blocksReadiness: true,
    requiresEditorialReview: true,
    resolutionKind: 'editorial',
    explanation:
      'Translation grouping has a locale collision/inconsistency; linking would risk wrong translation group.',
    requiredAction: 'Resolve duplicate/conflicting locale records manually; do not auto-link.',
    dependencies: ['translation-editorial-review'],
  },
  'translation-candidate-unverified': {
    blocksReadiness: false,
    requiresEditorialReview: true,
    resolutionKind: 'editorial',
    explanation:
      'Translation candidate exists but is unapproved; no translationOf/group IDs may be assigned.',
    requiredAction:
      'Review evidence in translation-editorial-review.json and approve/reject/defer explicitly before any linkage.',
    dependencies: ['translation-editorial-review', 'real-emdash-content-ids'],
  },
  heroImage: {
    blocksReadiness: false,
    requiresEditorialReview: true,
    resolutionKind: 'editorial-or-technical',
    explanation:
      'Hero image is referenced but no verified EmDash media ID/upload exists; external availability/licensing is not verified.',
    requiredAction:
      'Verify availability/licensing, retrieve/upload through controlled workflow, then map verified EmDash media ID.',
    dependencies: ['media-controlled-retrieval', 'emdash-media-id'],
  },
  heroImageAlt: {
    blocksReadiness: false,
    requiresEditorialReview: true,
    resolutionKind: 'technical',
    explanation: 'Alt text is preserved but featured image/media mapping is unresolved.',
    requiredAction: 'Map alt text only together with verified media ID mapping.',
    dependencies: ['media-controlled-retrieval', 'emdash-media-id'],
  },
  avatar: {
    blocksReadiness: false,
    requiresEditorialReview: true,
    resolutionKind: 'editorial-or-technical',
    explanation:
      'Avatar is referenced but no verified EmDash media ID/upload exists; external availability/licensing is not verified.',
    requiredAction:
      'Verify availability/licensing, retrieve/upload through controlled workflow, then map avatarMediaId.',
    dependencies: ['media-controlled-retrieval', 'emdash-media-id'],
  },
  'byline-avatar-media': {
    blocksReadiness: false,
    requiresEditorialReview: true,
    resolutionKind: 'editorial-or-technical',
    explanation: 'Byline avatar media ID is unresolved.',
    requiredAction: 'Upload/verify media and map avatarMediaId before write mode.',
    dependencies: ['media-controlled-retrieval', 'emdash-media-id'],
  },
  unknownFrontmatter: {
    blocksReadiness: false,
    requiresEditorialReview: true,
    resolutionKind: 'editorial',
    explanation: 'Unknown frontmatter keys are preserved but not mapped to verified EmDash fields.',
    requiredAction: 'Review preserved keys; map explicitly if needed or confirm safe to omit.',
  },
  'slug-mapping': {
    blocksReadiness: false,
    requiresEditorialReview: true,
    resolutionKind: 'technical',
    explanation:
      'Source locale-prefixed slug was mapped to leaf slug; destination route behavior must be verified.',
    requiredAction:
      'Confirm EmDash route/locale/slug behavior against real destination before write mode.',
    dependencies: ['emdash-route-verification'],
  },
  'pubDate-mapping': {
    blocksReadiness: false,
    requiresEditorialReview: true,
    resolutionKind: 'technical',
    explanation: 'pubDate mapped to publishedAt only; createdAt intentionally not inferred.',
    requiredAction: 'Confirm date semantics; set createdAt only with verified evidence.',
  },
};

function defaultRule(construct: string, severity: 'error' | 'warning' | 'info'): Rule {
  if (RULES[construct]) return RULES[construct];
  if (severity === 'error') {
    return {
      blocksReadiness: true,
      requiresEditorialReview: false,
      resolutionKind: 'technical',
      explanation: `Error diagnostic "${construct}" prevents safe import readiness.`,
      requiredAction: 'Resolve the error and regenerate artifacts.',
    };
  }
  // Warning/info unresolved fidelity/mapping issue: does not auto-block, but requires review/confirmation.
  return {
    blocksReadiness: false,
    requiresEditorialReview: true,
    resolutionKind: 'editorial-or-technical',
    explanation: `Unresolved warning "${construct}" leaves source information unmapped or unverified for EmDash destination.`,
    requiredAction:
      'Review preserved source value and either map with verified evidence or explicitly confirm omission.',
  };
}

function categoryForConstruct(construct: string): string {
  if (construct.startsWith('translation')) return 'translation';
  if (construct.startsWith('taxonomy')) return 'taxonomy';
  if (
    construct.includes('author') ||
    construct.includes('byline') ||
    construct.includes('avatar') ||
    construct === 'role' ||
    construct === 'social' ||
    construct === 'bodyMarkdown' ||
    construct === 'isGuest'
  )
    return 'author-byline';
  if (
    construct.includes('heroImage') ||
    construct.includes('media') ||
    construct === 'image' ||
    construct === 'avatar'
  )
    return 'media';
  if (construct.includes('slug') || construct.includes('route')) return 'locale-slug';
  if (construct.includes('pubDate') || construct.includes('date')) return 'dates';
  if (
    construct === 'unknownFrontmatter' ||
    construct === 'keywords' ||
    construct === 'comment' ||
    construct === 'readingTime' ||
    construct === 'faqs' ||
    construct === 'review' ||
    construct === 'license' ||
    construct === 'acquireLicensePage' ||
    construct === 'creditText' ||
    construct === 'copyrightNotice' ||
    construct === 'creator' ||
    construct === 'editDate' ||
    construct === 'authorURL' ||
    construct === 'authorImage'
  )
    return 'unmapped-source-fields';
  if (
    construct.includes('schema') ||
    construct.includes('payload') ||
    construct.includes('intermediate') ||
    construct.includes('portable-text') ||
    construct.includes('codeBlock')
  )
    return 'schema-content';
  return 'other';
}

export function buildMigrationReadiness(input: {
  importPlan: ImportPlan;
  importReport: ImportReport;
  byline: BylineResolutionReport;
  taxonomy: TaxonomyResolutionReport;
  translation: TranslationResolutionReport;
  media: MediaInventoryReport;
}): ReadinessResult {
  const records: RecordReadiness[] = [];
  const exceptions: ReadinessException[] = [];
  const seenExceptionIds = new Set<string>();

  const pushException = (ex: ReadinessException) => {
    // deterministic dedupe: same id means same source+construct+diagnostic identity
    if (seenExceptionIds.has(ex.exceptionId)) return;
    seenExceptionIds.add(ex.exceptionId);
    exceptions.push(ex);
  };

  const isAdjudicationValidationDiagnostic = (d: Diagnostic) =>
    d.construct.startsWith('byline-adjudication-') && d.construct !== 'byline-adjudication-input';

  const planRecords = input.importPlan.records ?? [];
  const adjudications = input.byline.adjudications ?? [];
  const validationDiagsByRecord = new Map<string, Diagnostic[]>();
  const unmatchedValidationDiags: Diagnostic[] = [];
  for (const d of (input.byline.diagnostics ?? []).filter(isAdjudicationValidationDiagnostic)) {
    const matchingValidation = adjudications.find((v) =>
      (v.diagnostics ?? []).some((vd) => diagnosticIdentity(vd) === diagnosticIdentity(d)),
    );
    const recordById = matchingValidation
      ? planRecords.find((r) => r.sourceId === matchingValidation.decision.sourceId)
      : undefined;
    const recordByPath = planRecords.filter((r) => r.sourcePath === d.sourcePath);
    const target =
      recordById ??
      (recordByPath.length === 1
        ? recordByPath[0]
        : recordByPath.find((r) => {
            const locale = (r.preserved.locale as string | undefined) ?? (r.payload as any)?.locale;
            const slug =
              (r.preserved.sourceSlugFull as string | undefined) ?? (r.payload as any)?.slug;
            return (!d.locale || d.locale === locale) && (!d.slug || d.slug === slug);
          }));
    if (!target) {
      unmatchedValidationDiags.push(d);
      continue;
    }
    const list = validationDiagsByRecord.get(target.sourceId) ?? [];
    if (!list.some((existing) => diagnosticIdentity(existing) === diagnosticIdentity(d))) {
      list.push(d);
      validationDiagsByRecord.set(target.sourceId, list);
    }
  }

  const reportDiagByRecord = new Map<string, Diagnostic[]>();
  for (const d of input.importReport.diagnostics ?? []) {
    const keys = [
      `${d.sourcePath}||${d.locale ?? ''}||${d.slug ?? ''}`,
      `${d.sourcePath}||${d.locale ?? ''}||`,
      `${d.sourcePath}||||`,
    ];
    for (const key of keys) {
      const arr = reportDiagByRecord.get(key) ?? [];
      arr.push(d);
      reportDiagByRecord.set(key, arr);
    }
  }

  for (const rec of input.importPlan.records ?? []) {
    const locale = (rec.preserved.locale as string | undefined) ?? (rec.payload as any)?.locale;
    const slug = (rec.preserved.sourceSlugFull as string | undefined) ?? (rec.payload as any)?.slug;
    const base = {
      sourceId: rec.sourceId,
      sourcePath: rec.sourcePath,
      contentType: rec.contentType,
      locale,
      slug,
      eligibility: rec.eligibility,
    };

    if (rec.eligibility === 'excluded' || rec.eligibility === 'unsupported') {
      const reason = rec.reason ?? 'excluded';
      const exId = stableId([rec.sourceId, rec.sourcePath, 'excluded', reason]);
      const diag: Diagnostic = {
        sourcePath: rec.sourcePath,
        locale,
        slug,
        construct: 'record-excluded',
        severity: 'error',
        reason: `Record excluded from import plan: ${reason}`,
      };
      pushException({
        exceptionId: exId,
        scope: 'record',
        ...base,
        category: 'record-eligibility',
        severity: 'error',
        construct: 'record-excluded',
        originalDiagnostic: diag,
        explanation: 'Record is excluded/unsupported in import plan and cannot be imported.',
        requiredAction:
          'Resolve source/normalization issue causing exclusion, then regenerate artifacts.',
        resolutionKind: 'technical',
        status: 'open',
        blocksReadiness: true,
        blocksContentReadiness: true,
        blocksTranslationRelationship: false,
        requiresEditorialReview: false,
        editorialApprovalStatus: 'not-required',
        dependencies: ['stage-3a-normalization'],
        evidenceRefs: ['import-plan.json', 'import-report.json'],
      });
      // Excluded/unsupported records still retain independent adjudication-validation
      // exceptions. The exclusion exception remains the primary eligibility blocker.
      const validationExceptionIds: string[] = [];
      const validationReasons: string[] = [];
      const validationDependencies = new Set<string>(['stage-3a-normalization']);
      let validationRequiresEditorialReview = false;
      for (const d of validationDiagsByRecord.get(rec.sourceId) ?? []) {
        const rule = defaultRule(d.construct, d.severity);
        const exceptionId = stableId([
          rec.sourceId,
          d.sourcePath,
          d.construct,
          d.severity,
          d.reason,
          d.remediation ?? '',
        ]);
        const validationException: ReadinessException = {
          exceptionId,
          scope: 'record',
          ...base,
          category: categoryForConstruct(d.construct),
          severity: d.severity,
          construct: d.construct,
          originalDiagnostic: d,
          explanation: rule.explanation,
          requiredAction: d.remediation
            ? `${rule.requiredAction} Remediation: ${d.remediation}`
            : rule.requiredAction,
          resolutionKind: rule.resolutionKind,
          status: 'open',
          blocksReadiness: rule.blocksReadiness || d.severity === 'error',
          blocksContentReadiness: rule.blocksReadiness || d.severity === 'error',
          blocksTranslationRelationship: false,
          requiresEditorialReview: rule.requiresEditorialReview,
          editorialApprovalStatus: rule.requiresEditorialReview ? 'pending' : 'not-required',
          dependencies: rule.dependencies ?? [],
          evidenceRefs: evidenceRefsForConstruct(d.construct),
        };
        pushException(validationException);
        validationExceptionIds.push(exceptionId);
        validationReasons.push(`${d.construct}:${d.severity}`);
        for (const dependency of validationException.dependencies) {
          validationDependencies.add(dependency);
        }
        validationRequiresEditorialReview ||= validationException.requiresEditorialReview;
      }
      records.push({
        ...base,
        readiness: 'excluded',
        contentReadiness: 'excluded',
        translationRelationshipReadiness: 'not-applicable',
        editorialApprovalStatus: validationRequiresEditorialReview ? 'pending' : 'not-required',
        reasons: [...new Set([reason, ...validationReasons])].sort(),
        blockingExceptionIds: [exId, ...validationExceptionIds].sort(),
        editorialExceptionIds: [],
        warningExceptionIds: [],
        relatedGroupExceptionIds: [],
        dependencyIds: [...validationDependencies].sort(),
      });
      continue;
    }

    const recExceptionIds: string[] = [];
    const unresolved = [...(rec.unresolved ?? [])];
    // Pull in report-level diagnostics for this record (e.g. translation-candidate-unverified) not present in per-record unresolved.
    const keys = [
      `${rec.sourcePath}||${locale ?? ''}||${slug ?? ''}`,
      `${rec.sourcePath}||${locale ?? ''}||`,
      `${rec.sourcePath}||||`,
    ];
    const seenExtra = new Set<string>();
    for (const key of keys) {
      for (const d of reportDiagByRecord.get(key) ?? []) {
        const dk = `${d.construct}|${d.severity}|${d.reason}`;
        if (seenExtra.has(dk)) continue;
        seenExtra.add(dk);
        if (
          !unresolved.some(
            (u) =>
              u.construct === d.construct && u.reason === d.reason && u.severity === d.severity,
          )
        ) {
          unresolved.push(d);
        }
      }
    }
    for (const d of validationDiagsByRecord.get(rec.sourceId) ?? []) {
      if (
        !unresolved.some(
          (u) => u.construct === d.construct && u.reason === d.reason && u.severity === d.severity,
        )
      ) {
        unresolved.push(d);
      }
    }
    for (const d of unresolved) {
      const rule = defaultRule(d.construct, d.severity);
      const exceptionId = stableId([
        rec.sourceId,
        d.sourcePath,
        d.construct,
        d.severity,
        d.reason,
        d.remediation ?? '',
      ]);
      const ex: ReadinessException = {
        exceptionId,
        scope: 'record',
        ...base,
        category: categoryForConstruct(d.construct),
        severity: d.severity,
        construct: d.construct,
        originalDiagnostic: d,
        explanation: rule.explanation,
        requiredAction: d.remediation
          ? `${rule.requiredAction} Remediation: ${d.remediation}`
          : rule.requiredAction,
        resolutionKind: rule.resolutionKind,
        status: 'open',
        blocksReadiness: rule.blocksReadiness || d.severity === 'error',
        blocksContentReadiness: rule.blocksReadiness || d.severity === 'error',
        blocksTranslationRelationship: false,
        requiresEditorialReview: rule.requiresEditorialReview,
        editorialApprovalStatus: rule.requiresEditorialReview ? 'pending' : 'not-required',
        dependencies: rule.dependencies ?? [],
        evidenceRefs: evidenceRefsForConstruct(d.construct),
      };
      // Escalate known conflict cases from byline report.
      if (d.construct === 'authorRef' && /status=conflict/.test(d.reason)) {
        ex.blocksReadiness = true;
        ex.blocksContentReadiness = true;
        ex.requiresEditorialReview = true;
        ex.resolutionKind = 'editorial';
        ex.explanation =
          'Author reference resolves to conflicting byline candidates/metadata; identity would be guessed.';
      }
      pushException(ex);
      recExceptionIds.push(exceptionId);
    }

    const recExceptions = exceptions.filter(
      (e) => e.scope === 'record' && e.sourceId === rec.sourceId,
    );
    const blocking = recExceptions
      .filter((e) => e.blocksContentReadiness)
      .map((e) => e.exceptionId);
    const editorial = recExceptions
      .filter((e) => e.requiresEditorialReview && !e.blocksContentReadiness)
      .map((e) => e.exceptionId);
    const warningOnly = recExceptions
      .filter((e) => !e.blocksContentReadiness && !e.requiresEditorialReview)
      .map((e) => e.exceptionId);
    const deps = [...new Set(recExceptions.flatMap((e) => e.dependencies))].sort();
    let readiness: ReadinessState = 'ready';
    if (blocking.length > 0) readiness = 'blocked';
    else if (editorial.length > 0 || recExceptions.length > 0)
      readiness = 'requires-editorial-review';
    const reasons = recExceptions.map((e) => `${e.construct}:${e.severity}`);
    const editorialApprovalStatus = recExceptions.some((e) => e.requiresEditorialReview)
      ? 'pending'
      : 'not-required';
    records.push({
      ...base,
      readiness,
      contentReadiness: readiness,
      translationRelationshipReadiness: 'not-applicable',
      editorialApprovalStatus,
      reasons: [...new Set(reasons)].sort(),
      blockingExceptionIds: blocking.sort(),
      editorialExceptionIds: editorial.sort(),
      warningExceptionIds: warningOnly.sort(),
      relatedGroupExceptionIds: [],
      dependencyIds: deps,
    });
  }

  // Orphaned byline profiles: editorial decision required (not auto-deleted/mapped).
  for (const orphan of input.byline.orphanedProfiles ?? []) {
    const ex: ReadinessException = {
      exceptionId: stableId(['orphan-profile', orphan.sourceId, orphan.sourcePath]),
      scope: 'record',
      sourceId: orphan.sourceId,
      sourcePath: orphan.sourcePath,
      contentType: 'author',
      category: 'author-byline',
      severity: 'warning',
      construct: 'orphaned-author-profile',
      originalDiagnostic: {
        sourcePath: orphan.sourcePath,
        slug: orphan.sourceSlug,
        construct: 'orphaned-author-profile',
        severity: 'warning',
        reason: `Author profile "${orphan.displayName}" (${orphan.sourceSlug}) is not referenced by any migrated post.`,
        remediation:
          'Decide whether to import as standalone byline, merge, or exclude; do not invent references.',
      },
      explanation:
        'Author profile exists but no post references it; importing/linking would invent usage.',
      requiredAction:
        'Editorial decision: import as standalone byline, keep out of scope, or merge with evidence. No automatic action.',
      resolutionKind: 'editorial',
      status: 'open',
      blocksReadiness: false,
      blocksContentReadiness: false,
      blocksTranslationRelationship: false,
      requiresEditorialReview: true,
      editorialApprovalStatus: 'pending',
      dependencies: ['byline-resolution'],
      evidenceRefs: ['byline-resolution-report.json', 'byline-mapping.json'],
    };
    pushException(ex);
    const target = records.find((r) => r.sourceId === orphan.sourceId);
    if (target) {
      if (!target.editorialExceptionIds.includes(ex.exceptionId))
        target.editorialExceptionIds.push(ex.exceptionId);
      if (!target.reasons.includes('orphaned-author-profile:warning'))
        target.reasons.push('orphaned-author-profile:warning');
      target.editorialExceptionIds.sort();
      target.reasons.sort();
      target.dependencyIds = [...new Set([...target.dependencyIds, ...ex.dependencies])].sort();
      if (target.contentReadiness === 'ready') {
        target.readiness = 'requires-editorial-review';
        target.contentReadiness = 'requires-editorial-review';
      }
      target.editorialApprovalStatus = 'pending';
    }
  }

  // Fatal adjudication input/schema errors must be visible in exception registry.
  for (const d of input.importReport.diagnostics ?? []) {
    if (d.construct !== 'byline-adjudication-input' || d.severity !== 'error') continue;
    const exceptionId = stableId([
      d.sourcePath,
      d.construct,
      d.severity,
      d.reason,
      d.remediation ?? '',
    ]);
    pushException({
      exceptionId,
      scope: 'file',
      sourcePath: d.sourcePath,
      category: 'other',
      severity: 'error',
      construct: d.construct,
      originalDiagnostic: d,
      explanation:
        'Adjudication input is invalid or unreadable; byline adjudication cannot be trusted.',
      requiredAction:
        d.remediation || 'Fix adjudication input file/path/schema before migration/import.',
      resolutionKind: 'technical',
      status: 'open',
      blocksReadiness: true,
      blocksContentReadiness: true,
      blocksTranslationRelationship: false,
      requiresEditorialReview: false,
      editorialApprovalStatus: 'not-required',
      dependencies: ['byline-resolution'],
      evidenceRefs: ['byline-resolution-report.json'],
    });
  }

  // Validation diagnostics that cannot be tied to a planned record still fail closed.
  for (const d of unmatchedValidationDiags) {
    const exceptionId = stableId([
      d.sourcePath,
      d.construct,
      d.severity,
      d.reason,
      d.remediation ?? '',
    ]);
    const rule = defaultRule(d.construct, d.severity);
    pushException({
      exceptionId,
      scope: 'file',
      sourcePath: d.sourcePath,
      category: categoryForConstruct(d.construct),
      severity: d.severity,
      construct: d.construct,
      originalDiagnostic: d,
      explanation: rule.explanation,
      requiredAction: d.remediation
        ? `${rule.requiredAction} Remediation: ${d.remediation}`
        : rule.requiredAction,
      resolutionKind: rule.resolutionKind,
      status: 'open',
      blocksReadiness: rule.blocksReadiness || d.severity === 'error',
      blocksContentReadiness: rule.blocksReadiness || d.severity === 'error',
      blocksTranslationRelationship: false,
      requiresEditorialReview: rule.requiresEditorialReview,
      editorialApprovalStatus: rule.requiresEditorialReview ? 'pending' : 'not-required',
      dependencies: rule.dependencies ?? [],
      evidenceRefs: ['byline-resolution-report.json'],
    });
  }

  // Candidate-level translation exceptions (explicit, even though per-record diagnostics exist).
  for (const cand of input.translation.candidates ?? []) {
    if (!cand) continue;
    const severity = cand.classification === 'conflicting' ? 'error' : 'warning';
    const relationshipBlocked = cand.classification === 'conflicting';
    const reason =
      cand.classification === 'conflicting'
        ? `Translation candidate ${cand.candidateId} is conflicting and must not be linked.`
        : cand.classification === 'strong'
          ? `Translation candidate ${cand.candidateId} has strong evidence but is not editorially approved; no translationOf/group IDs may be assigned.`
          : `Translation candidate ${cand.candidateId} is ${cand.classification}; requires editorial review before any linkage.`;
    const affectedRecords: AffectedRecordRef[] = (cand.sourceRecords ?? []).map((sr) => ({
      sourceId: sr.sourceId,
      sourcePath: sr.sourcePath,
      contentType: 'post',
      locale: sr.locale,
      slug: sr.slug,
    }));
    const ex: ReadinessException = {
      exceptionId: stableId(['translation-candidate', cand.candidateId, cand.classification]),
      scope: 'translation-candidate',
      candidateId: cand.candidateId,
      sourcePath: '(translation-candidate)',
      contentType: 'post',
      locale: (cand.localesPresent ?? []).join(','),
      slug: cand.candidateId,
      affectedRecords,
      category: 'translation',
      severity,
      construct: 'translation-candidate-review',
      originalDiagnostic: {
        sourcePath: '(translation-candidate)',
        construct: 'translation-candidate-review',
        severity,
        reason,
        remediation:
          'Review translation-resolution-report.md and translation-editorial-review.json; no auto-linking.',
      },
      explanation:
        cand.classification === 'conflicting'
          ? 'Conflicting evidence means candidate locales may not be true translations; linking is unsafe. Standalone post content may still be importable if record-level blockers are absent.'
          : cand.classification === 'strong'
            ? 'Strong evidence exists, but approval and real destination IDs are still required; no automatic linkage. Standalone post content readiness is separate.'
            : 'Partial/missing evidence is insufficient for automatic linkage; human approval required. Standalone post content readiness is separate.',
      requiredAction:
        'Editorial review required. Approve/reject/defer explicitly. Never assign translationOf/group IDs without real destination IDs and approval.',
      resolutionKind: 'editorial',
      status: 'open',
      blocksReadiness: false,
      blocksContentReadiness: false,
      blocksTranslationRelationship: relationshipBlocked,
      requiresEditorialReview: true,
      editorialApprovalStatus: 'pending',
      dependencies: ['translation-editorial-review', 'real-emdash-content-ids'],
      evidenceRefs: ['translation-resolution-report.json', 'translation-editorial-review.json'],
    };
    pushException(ex);
    for (const sr of affectedRecords) {
      const target = records.find((r) => r.sourceId === sr.sourceId);
      if (!target) continue;
      if (!target.relatedGroupExceptionIds.includes(ex.exceptionId))
        target.relatedGroupExceptionIds.push(ex.exceptionId);
      target.relatedGroupExceptionIds.sort();
      // Translation relationship state is separate from content readiness.
      if (relationshipBlocked) target.translationRelationshipReadiness = 'blocked';
      else if (target.translationRelationshipReadiness !== 'blocked')
        target.translationRelationshipReadiness = 'requires-editorial-review';
      target.editorialApprovalStatus = 'pending';
      target.dependencyIds = [...new Set([...target.dependencyIds, ...ex.dependencies])].sort();
    }
  }

  // Final sort/determinism.
  exceptions.sort((a, b) =>
    (
      a.scope +
      (a.sourcePath ?? '') +
      (a.sourceId ?? a.candidateId ?? '') +
      a.construct +
      a.originalDiagnostic.reason +
      a.exceptionId
    ).localeCompare(
      b.scope +
        (b.sourcePath ?? '') +
        (b.sourceId ?? b.candidateId ?? '') +
        b.construct +
        b.originalDiagnostic.reason +
        b.exceptionId,
    ),
  );
  records.sort((a, b) => (a.sourcePath + a.sourceId).localeCompare(b.sourcePath + b.sourceId));

  const byReadiness = {
    ready: 0,
    blocked: 0,
    'requires-editorial-review': 0,
    excluded: 0,
  } as Record<ReadinessState, number>;
  for (const r of records) byReadiness[r.readiness]++;
  // include global exceptions in counts
  const byLocale: Record<string, number> = {};
  for (const r of records) {
    const k = r.locale ?? 'n/a';
    byLocale[k] = (byLocale[k] ?? 0) + 1;
  }
  const exceptionsByCategory: Record<string, number> = {};
  const exceptionsBySeverity: Record<string, number> = {};
  const exceptionsByResolutionKind: Record<string, number> = {};
  for (const e of exceptions) {
    exceptionsByCategory[e.category] = (exceptionsByCategory[e.category] ?? 0) + 1;
    exceptionsBySeverity[e.severity] = (exceptionsBySeverity[e.severity] ?? 0) + 1;
    exceptionsByResolutionKind[e.resolutionKind] =
      (exceptionsByResolutionKind[e.resolutionKind] ?? 0) + 1;
  }
  const automaticResolution = exceptions.filter((e) => e.resolutionKind === 'automatic').length;
  const manualResolution = exceptions.length - automaticResolution;

  const byTranslationRelationshipReadiness: Record<string, number> = {};
  for (const r of records) {
    byTranslationRelationshipReadiness[r.translationRelationshipReadiness] =
      (byTranslationRelationshipReadiness[r.translationRelationshipReadiness] ?? 0) + 1;
  }
  const totals = {
    recordsAssessed: records.length,
    byReadiness,
    byContentReadiness: byReadiness,
    byTranslationRelationshipReadiness,
    byLocale,
    exceptions: exceptions.length,
    exceptionsByCategory,
    exceptionsBySeverity,
    exceptionsByResolutionKind,
    automaticResolution,
    manualResolution,
    unresolvedDiagnosticsBefore: input.importReport.totals.unresolvedFields,
    unresolvedDiagnosticsAfter: input.importReport.totals.unresolvedFields, // no auto-resolution performed
    diagnosticsPreserved: input.importReport.totals.unresolvedFields,
  };

  const report: MigrationReadinessReport = {
    version: 1,
    generatedAt: 'deterministic',
    stage: '3e1-readiness-gate',
    inputs: {
      importReportTotals: input.importReport.totals,
      bylineTotals: input.byline.totals,
      taxonomyTotals: input.taxonomy.totals,
      translationTotals: input.translation.totals,
      mediaTotals: input.media.totals,
    },
    severityPolicy: [
      'ready: no unresolved diagnostics/exceptions and no missing mandatory destination requirements for standalone content import.',
      'blocked: error-severity diagnostic, contradictory identity/evidence, or unresolved mandatory mapping that makes safe standalone content import impossible.',
      'requires-editorial-review: no blocking contradiction, but unresolved warnings require human/technical confirmation (media retrieval/licensing, route/date semantics, unmapped fields, byline decisions).',
      'excluded: record excluded/unsupported by Stage 3A/import plan.',
      'Translation relationship readiness is tracked separately from standalone content readiness; conflicting/partial/unapproved translation candidates do not auto-block standalone post content import.',
      'Warnings are not auto-promoted to ready; they remain readiness exceptions until resolved or explicitly accepted with evidence.',
      'No automatic resolution performed in this stage; unresolvedDiagnosticsBefore == unresolvedDiagnosticsAfter.',
    ],
    totals,
    records,
    recommendedOrder: [
      '1. Resolve blocked identity conflicts (byline authorRef conflicts) with editorial decision.',
      '2. Resolve translation conflicts/partial candidates editorially; keep pending until real destination IDs exist.',
      '3. Verify external media availability/licensing and perform controlled retrieval/upload; map real EmDash media IDs.',
      '4. Confirm slug/route and date-semantics mappings against real EmDash destination behavior.',
      '5. Review unknown/unmapped frontmatter fields and explicitly map or accept omission.',
      '6. Re-run dry-run gates; only mark ready when evidence shows no unresolved mandatory exceptions.',
    ],
  };

  return {
    report,
    registry: {
      version: 1,
      generatedAt: 'deterministic',
      stage: '3e1-readiness-gate',
      totals,
      exceptions,
    },
  };
}

function evidenceRefsForConstruct(construct: string): string[] {
  if (construct.startsWith('translation'))
    return ['translation-resolution-report.json', 'translation-editorial-review.json'];
  if (construct.includes('taxonomy'))
    return ['taxonomy-resolution-report.json', 'taxonomy-mapping.json'];
  if (
    construct.includes('author') ||
    construct.includes('byline') ||
    construct.includes('avatar') ||
    construct === 'role' ||
    construct === 'social' ||
    construct === 'bodyMarkdown' ||
    construct === 'isGuest'
  )
    return ['byline-resolution-report.json', 'byline-mapping.json', 'import-report.json'];
  if (construct.includes('heroImage') || construct === 'authorImage')
    return ['media-inventory-report.json', 'media-upload-manifest.json', 'import-report.json'];
  return ['import-report.json', 'mapping-report.json'];
}

export function renderMigrationReadinessReportMd(report: MigrationReadinessReport): string {
  const lines: string[] = [];
  lines.push('# EmDash Migration Readiness Report (Stage 3E-1)', '');
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(`- Records assessed: ${report.totals.recordsAssessed}`);
  lines.push(`- Ready: ${report.totals.byReadiness.ready}`);
  lines.push(`- Blocked: ${report.totals.byReadiness.blocked}`);
  lines.push(
    `- Requires editorial review: ${report.totals.byReadiness['requires-editorial-review']}`,
  );
  lines.push(`- Excluded: ${report.totals.byReadiness.excluded}`);
  lines.push(`- Exceptions: ${report.totals.exceptions}`);
  lines.push(`- Automatic resolution: ${report.totals.automaticResolution}`);
  lines.push(`- Manual resolution: ${report.totals.manualResolution}`);
  lines.push(
    `- Unresolved diagnostics before/after: ${report.totals.unresolvedDiagnosticsBefore} / ${report.totals.unresolvedDiagnosticsAfter}`,
  );
  lines.push('');
  lines.push('## Severity/readiness policy', '');
  for (const p of report.severityPolicy) lines.push(`- ${p}`);
  lines.push('');
  lines.push('## By locale (records)', '');
  for (const [k, v] of Object.entries(report.totals.byLocale).sort((a, b) =>
    a[0].localeCompare(b[0]),
  ))
    lines.push(`- ${k}: ${v}`);
  lines.push('');
  lines.push('## Exceptions by category', '');
  for (const [k, v] of Object.entries(report.totals.exceptionsByCategory).sort((a, b) =>
    a[0].localeCompare(b[0]),
  ))
    lines.push(`- ${k}: ${v}`);
  lines.push('');
  lines.push('## Recommended resolution order', '');
  for (const r of report.recommendedOrder) lines.push(`- ${r}`);
  lines.push('');
  lines.push('## Translation relationship readiness (separate from content)', '');
  for (const [k, v] of Object.entries(report.totals.byTranslationRelationshipReadiness ?? {}).sort(
    (a, b) => a[0].localeCompare(b[0]),
  ))
    lines.push(`- ${k}: ${v}`);
  lines.push('');
  lines.push('## Blocked records (standalone content)', '');
  const blocked = report.records.filter(
    (r) => r.contentReadiness === 'blocked' || r.readiness === 'blocked',
  );
  if (blocked.length === 0) lines.push('- none');
  for (const r of blocked)
    lines.push(`- ${r.sourcePath} (${r.sourceId}) :: ${r.reasons.join(', ')}`);
  lines.push('');
  lines.push('## Safety', '');
  lines.push(
    '- Offline assessment only. No remote EmDash/D1/R2/Cloudflare writes. No source content edits. No translation auto-approval/IDs.',
  );
  return lines.join('\n');
}

export function renderMigrationExceptionsReportMd(registry: MigrationExceptionRegistry): string {
  const lines: string[] = [];
  lines.push('# EmDash Migration Exception Registry (Stage 3E-1)', '');
  lines.push(`- Generated: ${registry.generatedAt}`);
  lines.push(`- Exceptions: ${registry.totals.exceptions}`);
  lines.push(`- Automatic resolution: ${registry.totals.automaticResolution}`);
  lines.push(`- Manual resolution: ${registry.totals.manualResolution}`);
  lines.push('');
  lines.push('## Exceptions', '');
  for (const e of registry.exceptions) {
    lines.push(`### ${e.exceptionId} [${e.severity}] ${e.construct}`);
    lines.push(`- Scope: ${e.scope}`);
    if (e.scope === 'record') {
      lines.push(`- Record: ${e.sourceId} (${e.sourcePath})`);
    } else {
      lines.push(`- Candidate: ${e.candidateId ?? e.slug ?? 'n/a'}`);
      lines.push(
        `- Affected records: ${(e.affectedRecords ?? []).map((r) => `${r.sourceId} (${r.sourcePath})`).join('; ') || 'none'}`,
      );
    }
    lines.push(`- Category: ${e.category}`);
    lines.push(
      `- Resolution: ${e.resolutionKind}; blocksContentReadiness=${e.blocksContentReadiness}; blocksTranslationRelationship=${e.blocksTranslationRelationship}; editorial=${e.requiresEditorialReview}`,
    );
    lines.push(`- Reason: ${e.originalDiagnostic.reason}`);
    lines.push(`- Explanation: ${e.explanation}`);
    lines.push(`- Required action: ${e.requiredAction}`);
    lines.push(`- Dependencies: ${e.dependencies.join(', ') || 'none'}`);
    lines.push('');
  }
  return lines.join('\n');
}
