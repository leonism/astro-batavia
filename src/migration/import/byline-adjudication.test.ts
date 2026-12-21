import { describe, expect, it } from 'vitest';
import { buildBylineResolution } from './byline.js';
import {
  normalizeBylineAdjudicationFile,
  validateBylineAdjudications,
} from './byline-adjudication.js';
import type { NormalizedAuthor, NormalizedPost } from '../types.js';

function post(locale: string, authorURL = 'dr-michael-rodriguez'): NormalizedPost {
  return {
    contentType: 'post',
    sourcePath: `src/content/blog/${locale}/future-of-artificial-intelligence.mdx`,
    sourceId: `post:${locale}:${locale}/blog/future-of-artificial-intelligence`,
    sourceHash: 'h',
    locale,
    slug: `${locale}/blog/future-of-artificial-intelligence`,
    title: 't',
    description: 'd',
    category: 'ai',
    tags: [],
    authorRef: 'Michael Rodriguez',
    authorURL,
    bodyMarkdown: 'body',
    bodyPortableText: [],
    diagnostics: [],
  } as any;
}
function author(): NormalizedAuthor {
  return {
    contentType: 'author',
    sourcePath: 'src/content/authors/michael-rodriguez.md',
    sourceId: 'author:michael-rodriguez',
    sourceHash: 'h',
    locale: undefined,
    slug: 'michael-rodriguez',
    name: 'Michael Rodriguez',
    bio: 'bio',
    bioIntermediateNodes: [],
    bodyIntermediateNodes: [],
    unknownFrontmatter: {},
    diagnostics: [],
  } as any;
}
function baseFile(status: 'pending' | 'approved' | 'rejected', over: any = {}) {
  return normalizeBylineAdjudicationFile({
    version: 1,
    stage: '3e2-byline-adjudication',
    generatedAt: 'deterministic',
    decisions: [
      {
        decisionId: 'd1',
        conflictKind: 'author-url-slug-mismatch',
        sourcePath: 'src/content/blog/en/future-of-artificial-intelligence.mdx',
        sourceId: 'post:en:en/blog/future-of-artificial-intelligence',
        locale: 'en',
        slug: 'en/blog/future-of-artificial-intelligence',
        authorRef: 'Michael Rodriguez',
        authorURL: 'dr-michael-rodriguez',
        candidateSourceIds: ['author:michael-rodriguez'],
        targetSourceId: status === 'pending' ? null : 'author:michael-rodriguez',
        targetSlug: status === 'pending' ? null : 'michael-rodriguez',
        status,
        reviewer: status === 'pending' ? null : 'editor@example.com',
        rationale: status === 'pending' ? null : 'Confirmed same person; URL slug drift.',
        evidenceRefs: status === 'pending' ? [] : ['byline-resolution-report.json'],
        decidedAt: status === 'pending' ? null : '2026-06-10',
        ...over,
      },
    ],
  });
}

describe('Stage 3E-2 byline adjudication', () => {
  it('keeps conflict blocked when no adjudication input supplied (backward-compatible)', () => {
    const out = buildBylineResolution({ posts: [post('en')], authors: [author()] });
    expect(out.report.totals.conflictedReferences).toBe(1);
    expect(out.report.totals.resolvedReferences).toBe(0);
  });

  it('pending decision does not resolve conflict and is preserved', () => {
    const file = baseFile('pending');
    const vals = validateBylineAdjudications(file, [author()]);
    const out = buildBylineResolution({
      posts: [post('en')],
      authors: [author()],
      adjudications: vals,
    });
    expect(out.report.totals.conflictedReferences).toBe(1);
    expect(out.report.totals.adjudicationsPending).toBe(1);
    expect(out.report.totals.adjudicationsApprovedApplied).toBe(0);
    expect(out.report.adjudications[0].decision.status).toBe('pending');
  });

  it('approved valid decision resolves only explicitly affected record', () => {
    const file = baseFile('approved');
    const vals = validateBylineAdjudications(file, [author()]);
    const out = buildBylineResolution({
      posts: [post('en'), post('es')],
      authors: [author()],
      adjudications: vals,
    });
    const en = out.report.postReferences.find((r) => r.locale === 'en')!;
    const es = out.report.postReferences.find((r) => r.locale === 'es')!;
    expect(en.resolutionStatus).toBe('resolved');
    expect(en.resolvedSourceId).toBe('author:michael-rodriguez');
    expect(es.resolutionStatus).toBe('conflict'); // not affected by EN decision
    expect(out.report.totals.resolvedReferences).toBe(1);
    expect(out.report.totals.conflictedReferences).toBe(1);
    expect(out.report.totals.adjudicationsApprovedApplied).toBe(1);
  });

  it('rejected decision remains blocked/unresolved', () => {
    const file = baseFile('rejected', { targetSourceId: null, targetSlug: null });
    const vals = validateBylineAdjudications(file, [author()]);
    const out = buildBylineResolution({
      posts: [post('en')],
      authors: [author()],
      adjudications: vals,
    });
    expect(out.report.totals.conflictedReferences).toBe(1);
    expect(out.report.totals.adjudicationsRejected).toBe(1);
  });

  it('invalid decisions are rejected (nonexistent target, missing rationale/evidence, contradictory)', () => {
    const badTarget = validateBylineAdjudications(
      baseFile('approved', { targetSourceId: 'author:nope', targetSlug: 'nope' }),
      [author()],
    );
    expect(badTarget[0].valid).toBe(false);
    expect(badTarget[0].diagnostics.some((d) => d.reason.includes('nonexistent'))).toBe(true);

    const missingRationale = validateBylineAdjudications(
      baseFile('approved', { rationale: null, evidenceRefs: [] }),
      [author()],
    );
    expect(missingRationale[0].valid).toBe(false);

    const contradictory = validateBylineAdjudications(
      normalizeBylineAdjudicationFile({
        version: 1,
        stage: '3e2-byline-adjudication',
        generatedAt: 'deterministic',
        decisions: [
          { ...baseFile('approved').decisions[0] },
          { ...baseFile('approved').decisions[0], decisionId: 'd2' },
        ],
      }),
      [author()],
    );
    expect(
      contradictory.some(
        (v) =>
          !v.valid &&
          v.diagnostics.some((d) => d.construct === 'byline-adjudication-contradictory'),
      ),
    ).toBe(true);
  });

  it('does not infer identity or overwrite silently; invalid approved target not applied', () => {
    const vals = validateBylineAdjudications(
      baseFile('approved', { targetSourceId: 'author:nope', targetSlug: 'nope' }),
      [author()],
    );
    const out = buildBylineResolution({
      posts: [post('en')],
      authors: [author()],
      adjudications: vals,
    });
    expect(out.report.totals.conflictedReferences).toBe(1);
    expect(out.report.totals.adjudicationsApprovedApplied).toBe(0);
    expect(out.report.postReferences[0].resolvedSourceId).toBe(null);
  });

  it('is deterministic across runs', () => {
    const file = baseFile('approved');
    const vals = validateBylineAdjudications(file, [author()]);
    const a = buildBylineResolution({
      posts: [post('en'), post('es'), post('ja')],
      authors: [author()],
      adjudications: vals,
    });
    const b = buildBylineResolution({
      posts: [post('en'), post('es'), post('ja')],
      authors: [author()],
      adjudications: vals,
    });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
