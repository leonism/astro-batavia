import { describe, expect, it } from 'vitest';
import { buildMigrationReadiness } from './readiness.js';
import type { ImportPlan, ImportReport } from './import/types.js';
import type { BylineResolutionReport } from './import/byline.js';
import type { TaxonomyResolutionReport } from './taxonomy.js';
import type { TranslationResolutionReport } from './translation.js';
import type { MediaInventoryReport } from './media.js';

function basePlan(records: any[]): ImportPlan {
  return {
    version: 1,
    generatedAt: 'deterministic',
    target: { name: 'emdash', emdashVersion: '1.8.0', evidence: [] },
    records,
  } as any;
}
function baseImportReport(records: any[], unresolvedFields: number): ImportReport {
  return {
    totals: {
      discovered: records.length,
      eligible: records.filter((r) => r.eligibility === 'eligible').length,
      eligibleWithUnresolved: records.length,
      eligibleReady: 0,
      excluded: 0,
      unsupported: 0,
      postsEligible: records.filter((r) => r.contentType === 'post').length,
      authorsEligible: records.filter((r) => r.contentType === 'author').length,
      blockedBySource: 0,
      unresolvedFields,
      translationCandidatesUnverified: 0,
    },
    diagnostics: [],
    records: [],
  } as any;
}
const byline = {
  totals: {},
  orphanedProfiles: [],
  conflicts: [],
} as unknown as BylineResolutionReport;
const taxonomy = {
  totals: { uniqueSourceTerms: 0, resolvedMappings: 0, unresolvedMappings: 0, collisions: 0 },
} as unknown as TaxonomyResolutionReport;
const media = {
  totals: { totalReferences: 0, missingLocalAssets: 0, requiresControlledRetrieval: 0 },
} as unknown as MediaInventoryReport;
const translation = {
  totals: { candidates: 0, approvedAutomatically: 0, translationOfIdsAssigned: 0 },
  candidates: [],
} as unknown as TranslationResolutionReport;

function rec(over: any) {
  return {
    sourceId: over.sourceId ?? 'post:en:one',
    sourcePath: over.sourcePath ?? 'src/content/blog/en/one.mdx',
    contentType: over.contentType ?? 'post',
    eligibility: over.eligibility ?? 'eligible',
    reason: over.reason,
    idempotency: {
      key: 'k',
      sourceId: over.sourceId ?? 'post:en:one',
      sourceHash: 'h',
      adapter: 'emdash-stage-3b/v1',
    },
    mapping: {},
    payload: { locale: 'en', slug: 'one' },
    unresolved: over.unresolved ?? [],
    preserved: { locale: 'en', sourceSlugFull: 'en/blog/one', ...(over.preserved ?? {}) },
  };
}
function diag(construct: string, severity: 'warning' | 'error' = 'warning', reason = 'r'): any {
  return {
    sourcePath: 'src/content/blog/en/one.mdx',
    locale: 'en',
    slug: 'en/blog/one',
    construct,
    severity,
    reason,
    remediation: 'fix',
  };
}

describe('Stage 3E-1 readiness gate', () => {
  it('classifies clean eligible record as ready (no unresolved)', () => {
    const plan = basePlan([rec({})]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 0),
      byline,
      taxonomy,
      translation,
      media,
    });
    expect(out.report.totals.byReadiness.ready).toBe(1);
    expect(out.report.totals.exceptions).toBe(0);
  });

  it('classifies unresolved warning-only record as requires-editorial-review', () => {
    const plan = basePlan([rec({ unresolved: [diag('unknownFrontmatter', 'warning')] })]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 1),
      byline,
      taxonomy,
      translation,
      media,
    });
    expect(out.report.totals.byReadiness['requires-editorial-review']).toBe(1);
    expect(out.report.totals.byReadiness.blocked).toBe(0);
  });

  it('classifies conflicting authorRef as blocked', () => {
    const plan = basePlan([
      rec({
        unresolved: [
          diag(
            'authorRef',
            'warning',
            'Author reference "X" not resolved to a byline profile (status=conflict; candidates=author:a)',
          ),
        ],
      }),
    ]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 1),
      byline,
      taxonomy,
      translation,
      media,
    });
    expect(out.report.records[0].readiness).toBe('blocked');
    expect(out.registry.exceptions[0].blocksReadiness).toBe(true);
  });

  it('classifies error diagnostics as blocked', () => {
    const plan = basePlan([rec({ unresolved: [diag('intermediate-nodes', 'error')] })]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 1),
      byline,
      taxonomy,
      translation,
      media,
    });
    expect(out.report.records[0].readiness).toBe('blocked');
  });

  it('handles multiple simultaneous blockers and editorial issues', () => {
    const plan = basePlan([
      rec({
        unresolved: [
          diag('authorRef', 'warning', 'status=conflict; candidates=a'),
          diag('heroImage', 'warning'),
          diag('translation-candidate-unverified', 'warning'),
        ],
      }),
    ]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 3),
      byline,
      taxonomy,
      translation,
      media,
    });
    expect(out.report.records[0].readiness).toBe('blocked');
    expect(out.report.records[0].blockingExceptionIds.length).toBeGreaterThan(0);
    expect(out.registry.exceptions.length).toBe(3);
  });

  it('marks excluded records as excluded', () => {
    const plan = basePlan([
      rec({ eligibility: 'excluded', reason: 'blocked-or-invalid-in-stage-3a', unresolved: [] }),
    ]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 0),
      byline,
      taxonomy,
      translation,
      media,
    });
    expect(out.report.records[0].readiness).toBe('excluded');
  });

  it('is deterministic (ids/order stable)', () => {
    const plan = basePlan([
      rec({ unresolved: [diag('heroImage', 'warning'), diag('slug-mapping', 'warning')] }),
    ]);
    const a = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 2),
      byline,
      taxonomy,
      translation,
      media,
    });
    const b = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 2),
      byline,
      taxonomy,
      translation,
      media,
    });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const ids = a.registry.exceptions.map((e) => e.exceptionId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('preserves original diagnostics in exceptions', () => {
    const d = diag('heroImage', 'warning', 'original reason');
    const plan = basePlan([rec({ unresolved: [d] })]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 1),
      byline,
      taxonomy,
      translation,
      media,
    });
    expect(out.registry.exceptions[0].originalDiagnostic.reason).toBe('original reason');
  });

  it('includes orphaned profile and conflicting/partial translation candidates as explicit exceptions', () => {
    const plan = basePlan([rec({})]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 0),
      byline: {
        ...byline,
        orphanedProfiles: [
          {
            sourceId: 'author:astro-batavia-team',
            sourcePath: 'src/content/authors/astro-batavia-team.md',
            sourceSlug: 'astro-batavia-team',
            displayName: 'Astro Batavia Team',
          },
        ],
      } as any,
      taxonomy,
      media,
      translation: {
        ...translation,
        candidates: [
          {
            candidateId: 'translation-candidate:devops-automation-strategies',
            classification: 'conflicting',
            localesPresent: ['en', 'es', 'ja'],
            missingLocales: [],
            sourceRecords: [{ sourcePath: 'src/content/blog/en/devops-automation-strategies.mdx' }],
          },
          {
            candidateId: 'translation-candidate:cloud-computing-evolution',
            classification: 'partial',
            localesPresent: ['en', 'es', 'ja'],
            missingLocales: [],
            sourceRecords: [{ sourcePath: 'src/content/blog/en/cloud-computing-evolution.mdx' }],
          },
          {
            candidateId: 'translation-candidate:ai-fundamentals',
            classification: 'strong',
            localesPresent: ['en', 'es', 'ja'],
            missingLocales: [],
            sourceRecords: [{ sourcePath: 'src/content/blog/en/ai-fundamentals.mdx' }],
          },
        ],
      } as any,
    });
    expect(
      out.registry.exceptions.some(
        (e) =>
          e.construct === 'orphaned-author-profile' && e.sourcePath.includes('astro-batavia-team'),
      ),
    ).toBe(true);
    const tr = out.registry.exceptions.filter(
      (e) => e.construct === 'translation-candidate-review',
    );
    expect(tr).toHaveLength(3);
    expect(
      tr.some(
        (e) =>
          e.severity === 'error' &&
          e.blocksReadiness === true &&
          e.sourceId.includes('devops-automation-strategies'),
      ),
    ).toBe(true);
    expect(
      tr.some(
        (e) =>
          e.severity === 'warning' &&
          e.requiresEditorialReview === true &&
          e.sourceId.includes('cloud-computing-evolution'),
      ),
    ).toBe(true);
    expect(
      tr.some(
        (e) =>
          e.severity === 'warning' &&
          e.requiresEditorialReview === true &&
          e.sourceId.includes('ai-fundamentals'),
      ),
    ).toBe(true);
  });

  it('keeps locale-specific exceptions and does not duplicate identical exception IDs', () => {
    const d = diag('heroImage', 'warning');
    const plan = basePlan([
      rec({
        sourceId: 'post:en:a',
        sourcePath: 'src/content/blog/en/a.mdx',
        unresolved: [d],
        preserved: { locale: 'en', sourceSlugFull: 'en/blog/a' },
      }),
      rec({
        sourceId: 'post:ja:a',
        sourcePath: 'src/content/blog/ja/a.mdx',
        unresolved: [
          { ...d, sourcePath: 'src/content/blog/ja/a.mdx', locale: 'ja', slug: 'ja/blog/a' },
        ],
        preserved: { locale: 'ja', sourceSlugFull: 'ja/blog/a' },
      }),
    ]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 2),
      byline,
      taxonomy,
      translation,
      media,
    });
    expect(out.registry.exceptions).toHaveLength(2);
    expect(new Set(out.registry.exceptions.map((e) => e.exceptionId)).size).toBe(2);
    expect(out.registry.exceptions.map((e) => e.locale).sort()).toEqual(['en', 'ja']);
  });

  it('handles missing/malformed optional fields without throwing', () => {
    const plan = basePlan([
      {
        sourceId: 'post:en:x',
        sourcePath: 'src/content/blog/en/x.mdx',
        contentType: 'post',
        eligibility: 'eligible',
        idempotency: {
          key: 'k',
          sourceId: 'post:en:x',
          sourceHash: 'h',
          adapter: 'emdash-stage-3b/v1',
        },
        mapping: {},
        payload: {},
        unresolved: [
          {
            sourcePath: 'src/content/blog/en/x.mdx',
            construct: 'weird',
            severity: 'warning',
            reason: 'x',
          },
        ],
        preserved: {},
      } as any,
    ]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records as any, 1),
      byline: { totals: {}, orphanedProfiles: [], conflicts: [] } as any,
      taxonomy,
      translation,
      media,
    });
    expect(out.report.totals.recordsAssessed).toBe(1);
    expect(out.registry.exceptions[0].construct).toBe('weird');
  });

  it('does not promote ready when unresolved mandatory dependency exists', () => {
    const plan = basePlan([rec({ unresolved: [diag('slug-mapping', 'warning')] })]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 1),
      byline,
      taxonomy,
      translation,
      media,
    });
    expect(out.report.records[0].readiness).not.toBe('ready');
  });
});
