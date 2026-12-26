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

  it('preserves adjudication validation exceptions for excluded and unsupported records', () => {
    const excludedDiagnostic = {
      ...diag('byline-adjudication-invalid', 'error', 'Excluded record evidence mismatch.'),
      sourcePath: 'src/content/blog/en/excluded.mdx',
      locale: 'en',
      slug: 'en/blog/excluded',
    };
    const unsupportedDiagnostic = {
      ...diag('byline-adjudication-target', 'error', 'Unsupported record target mismatch.'),
      sourcePath: 'src/content/blog/es/unsupported.mdx',
      locale: 'es',
      slug: 'es/blog/unsupported',
    };
    const plan = basePlan([
      rec({
        sourceId: 'post:en:excluded',
        sourcePath: excludedDiagnostic.sourcePath,
        eligibility: 'excluded',
        reason: 'blocked-by-source-validation',
        preserved: { locale: 'en', sourceSlugFull: excludedDiagnostic.slug },
      }),
      rec({
        sourceId: 'post:es:unsupported',
        sourcePath: unsupportedDiagnostic.sourcePath,
        eligibility: 'unsupported',
        reason: 'unsupported-source-construct',
        preserved: { locale: 'es', sourceSlugFull: unsupportedDiagnostic.slug },
      }),
    ]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 0),
      byline: {
        ...byline,
        diagnostics: [excludedDiagnostic, unsupportedDiagnostic],
      } as any,
      taxonomy,
      translation,
      media,
    });

    expect(out.report.records).toHaveLength(2);
    expect(out.report.records.every((record) => record.readiness === 'excluded')).toBe(true);
    expect(out.registry.exceptions).toHaveLength(4);
    for (const [sourceId, diagnostic] of [
      ['post:en:excluded', excludedDiagnostic],
      ['post:es:unsupported', unsupportedDiagnostic],
    ] as const) {
      const record = out.report.records.find((item) => item.sourceId === sourceId)!;
      const validationException = out.registry.exceptions.find(
        (item) => item.sourceId === sourceId && item.construct === diagnostic.construct,
      );
      const exclusionException = out.registry.exceptions.find(
        (item) => item.sourceId === sourceId && item.construct === 'record-excluded',
      );
      expect(validationException).toBeDefined();
      expect(validationException?.originalDiagnostic).toEqual(diagnostic);
      expect(exclusionException).toBeDefined();
      expect(record.blockingExceptionIds).toContain(validationException?.exceptionId);
      expect(record.blockingExceptionIds).toContain(exclusionException?.exceptionId);
      expect(record.blockingExceptionIds).toHaveLength(2);
    }
    expect(out.report.totals.exceptions).toBe(4);
    expect(new Set(out.registry.exceptions.map((item) => item.exceptionId)).size).toBe(4);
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

  it('records byline adjudication validation diagnostics once on the affected record', () => {
    const validationDiag = diag(
      'byline-adjudication-invalid',
      'error',
      'Adjudication d1 authorRef mismatch (expected X).',
    );
    const plan = basePlan([rec({})]);
    const importReport = baseImportReport(plan.records, 0);
    importReport.diagnostics.push(validationDiag);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport,
      byline: {
        ...byline,
        diagnostics: [validationDiag, { ...validationDiag }],
      } as any,
      taxonomy,
      translation,
      media,
    });
    const matches = out.registry.exceptions.filter(
      (e) =>
        e.construct === 'byline-adjudication-invalid' &&
        e.originalDiagnostic.reason.includes('authorRef mismatch'),
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].scope).toBe('record');
    expect(matches[0].sourceId).toBe('post:en:one');
    expect(out.report.totals.exceptions).toBe(1);
    expect(out.report.records[0].blockingExceptionIds).toContain(matches[0].exceptionId);
    expect(out.report.records[0].contentReadiness).toBe('blocked');
  });

  it('includes orphaned profile and conflicting/partial/strong translation candidates as explicit exceptions', () => {
    const plan = basePlan([
      rec({
        sourceId: 'author:astro-batavia-team',
        sourcePath: 'src/content/authors/astro-batavia-team.md',
        contentType: 'author',
        preserved: { locale: undefined, sourceSlugFull: 'astro-batavia-team' },
      }),
      rec({
        sourceId: 'post:en:ai-fundamentals',
        sourcePath: 'src/content/blog/en/ai-fundamentals.mdx',
        preserved: { locale: 'en', sourceSlugFull: 'en/blog/ai-fundamentals' },
      }),
    ]);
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
            sourceRecords: [
              {
                sourceId: 'post:en:devops-automation-strategies',
                sourcePath: 'src/content/blog/en/devops-automation-strategies.mdx',
                locale: 'en',
                slug: 'en/blog/devops-automation-strategies',
              },
              {
                sourceId: 'post:es:devops-automation-strategies',
                sourcePath: 'src/content/blog/es/devops-automation-strategies.mdx',
                locale: 'es',
                slug: 'es/blog/devops-automation-strategies',
              },
              {
                sourceId: 'post:ja:devops-automation-strategies',
                sourcePath: 'src/content/blog/ja/devops-automation-strategies.mdx',
                locale: 'ja',
                slug: 'ja/blog/devops-automation-strategies',
              },
            ],
          },
          {
            candidateId: 'translation-candidate:cloud-computing-evolution',
            classification: 'partial',
            localesPresent: ['en', 'es', 'ja'],
            missingLocales: [],
            sourceRecords: [
              {
                sourceId: 'post:en:cloud-computing-evolution',
                sourcePath: 'src/content/blog/en/cloud-computing-evolution.mdx',
                locale: 'en',
                slug: 'en/blog/cloud-computing-evolution',
              },
            ],
          },
          {
            candidateId: 'translation-candidate:ai-fundamentals',
            classification: 'strong',
            localesPresent: ['en', 'es', 'ja'],
            missingLocales: [],
            sourceRecords: [
              {
                sourceId: 'post:en:ai-fundamentals',
                sourcePath: 'src/content/blog/en/ai-fundamentals.mdx',
                locale: 'en',
                slug: 'en/blog/ai-fundamentals',
              },
              {
                sourceId: 'post:es:ai-fundamentals',
                sourcePath: 'src/content/blog/es/ai-fundamentals.mdx',
                locale: 'es',
                slug: 'es/blog/ai-fundamentals',
              },
            ],
          },
        ],
      } as any,
    });

    const orphan = out.registry.exceptions.find((e) => e.construct === 'orphaned-author-profile');
    expect(orphan?.sourceId).toBe('author:astro-batavia-team');
    const authorRecord = out.report.records.find((r) => r.sourceId === 'author:astro-batavia-team');
    expect(authorRecord?.editorialExceptionIds).toContain(orphan?.exceptionId);
    expect(authorRecord?.reasons).toContain('orphaned-author-profile:warning');
    expect(authorRecord?.contentReadiness).toBe('requires-editorial-review');

    const tr = out.registry.exceptions.filter(
      (e) => e.construct === 'translation-candidate-review',
    );
    expect(tr).toHaveLength(3);
    const conflict = tr.find((e) => e.candidateId?.includes('devops-automation-strategies'))!;
    expect(conflict.scope).toBe('translation-candidate');
    expect(conflict.sourceId).toBeUndefined();
    expect(conflict.sourcePath).toBe('(translation-candidate)');
    expect(conflict.originalDiagnostic.sourcePath).toBe('(translation-candidate)');
    expect(conflict.blocksContentReadiness).toBe(false);
    expect(conflict.blocksTranslationRelationship).toBe(true);
    expect(conflict.affectedRecords?.map((r) => r.sourceId).sort()).toEqual([
      'post:en:devops-automation-strategies',
      'post:es:devops-automation-strategies',
      'post:ja:devops-automation-strategies',
    ]);
    expect(conflict.affectedRecords?.map((r) => r.sourcePath).sort()).toEqual([
      'src/content/blog/en/devops-automation-strategies.mdx',
      'src/content/blog/es/devops-automation-strategies.mdx',
      'src/content/blog/ja/devops-automation-strategies.mdx',
    ]);

    const partial = tr.find((e) => e.candidateId?.includes('cloud-computing-evolution'))!;
    expect(partial.blocksContentReadiness).toBe(false);
    expect(partial.blocksTranslationRelationship).toBe(false);
    expect(partial.requiresEditorialReview).toBe(true);

    const strong = tr.find((e) => e.candidateId?.includes('ai-fundamentals'))!;
    expect(strong.scope).toBe('translation-candidate');
    expect(strong.affectedRecords?.map((r) => r.sourceId).sort()).toEqual([
      'post:en:ai-fundamentals',
      'post:es:ai-fundamentals',
    ]);
  });

  it('conflicting translation relationship does not block standalone content import', () => {
    const plan = basePlan([
      rec({
        sourceId: 'post:en:devops-automation-strategies',
        sourcePath: 'src/content/blog/en/devops-automation-strategies.mdx',
        preserved: { locale: 'en', sourceSlugFull: 'en/blog/devops-automation-strategies' },
      }),
      rec({
        sourceId: 'post:es:devops-automation-strategies',
        sourcePath: 'src/content/blog/es/devops-automation-strategies.mdx',
        preserved: { locale: 'es', sourceSlugFull: 'es/blog/devops-automation-strategies' },
      }),
    ]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 0),
      byline,
      taxonomy,
      media,
      translation: {
        ...translation,
        candidates: [
          {
            candidateId: 'translation-candidate:devops-automation-strategies',
            classification: 'conflicting',
            localesPresent: ['en', 'es'],
            missingLocales: ['ja'],
            sourceRecords: [
              {
                sourceId: 'post:en:devops-automation-strategies',
                sourcePath: 'src/content/blog/en/devops-automation-strategies.mdx',
                locale: 'en',
                slug: 'en/blog/devops-automation-strategies',
              },
              {
                sourceId: 'post:es:devops-automation-strategies',
                sourcePath: 'src/content/blog/es/devops-automation-strategies.mdx',
                locale: 'es',
                slug: 'es/blog/devops-automation-strategies',
              },
            ],
          },
        ],
      } as any,
    });

    for (const r of out.report.records) {
      expect(r.contentReadiness).toBe('ready');
      expect(r.readiness).toBe('ready');
      expect(r.translationRelationshipReadiness).toBe('blocked');
      expect(r.relatedGroupExceptionIds).toHaveLength(1);
    }
    const ex = out.registry.exceptions.find((e) => e.construct === 'translation-candidate-review')!;
    expect(ex.blocksContentReadiness).toBe(false);
    expect(ex.blocksTranslationRelationship).toBe(true);
  });

  it('keeps record/group exception references consistent (no orphaned IDs)', () => {
    const plan = basePlan([
      rec({
        sourceId: 'author:astro-batavia-team',
        sourcePath: 'src/content/authors/astro-batavia-team.md',
        contentType: 'author',
        preserved: { locale: undefined, sourceSlugFull: 'astro-batavia-team' },
      }),
      rec({
        sourceId: 'post:en:one',
        sourcePath: 'src/content/blog/en/one.mdx',
        unresolved: [diag('heroImage', 'warning')],
        preserved: { locale: 'en', sourceSlugFull: 'en/blog/one' },
      }),
    ]);
    const out = buildMigrationReadiness({
      importPlan: plan,
      importReport: baseImportReport(plan.records, 1),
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
            candidateId: 'translation-candidate:one',
            classification: 'partial',
            localesPresent: ['en'],
            missingLocales: ['es', 'ja'],
            sourceRecords: [
              {
                sourceId: 'post:en:one',
                sourcePath: 'src/content/blog/en/one.mdx',
                locale: 'en',
                slug: 'en/blog/one',
              },
            ],
          },
        ],
      } as any,
    });

    const ids = new Set(out.registry.exceptions.map((e) => e.exceptionId));
    for (const r of out.report.records) {
      for (const id of [
        ...r.blockingExceptionIds,
        ...r.editorialExceptionIds,
        ...r.warningExceptionIds,
        ...r.relatedGroupExceptionIds,
      ]) {
        expect(ids.has(id)).toBe(true);
      }
    }
    // every record-scope exception belongs to its record
    for (const e of out.registry.exceptions.filter((e) => e.scope === 'record')) {
      const rec = out.report.records.find((r) => r.sourceId === e.sourceId);
      expect(rec).toBeTruthy();
      const all = [
        ...(rec?.blockingExceptionIds ?? []),
        ...(rec?.editorialExceptionIds ?? []),
        ...(rec?.warningExceptionIds ?? []),
      ];
      expect(all).toContain(e.exceptionId);
    }
    // group exceptions referenced by affected records
    for (const e of out.registry.exceptions.filter((e) => e.scope === 'translation-candidate')) {
      for (const affected of e.affectedRecords ?? []) {
        const rec = out.report.records.find((r) => r.sourceId === affected.sourceId);
        expect(rec?.relatedGroupExceptionIds).toContain(e.exceptionId);
      }
    }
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
    expect(out.registry.exceptions[0].scope).toBe('record');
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
