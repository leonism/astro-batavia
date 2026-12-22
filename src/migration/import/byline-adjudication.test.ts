import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildBylineResolution } from './byline.js';
import {
  loadBylineAdjudicationFile,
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

  it('fails closed on malformed adjudication JSON', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'byline-adj-'));
    const p = path.join(dir, 'byline-adjudication.json');
    await fs.writeFile(p, '{not json', 'utf8');
    const res = await loadBylineAdjudicationFile(p, { required: true });
    expect(res.file).toBeNull();
    expect(res.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    expect(res.diagnostics[0].reason).toMatch(/Failed to read\/parse/);
  });

  it('fails closed on explicit unreadable/missing adjudication path', async () => {
    const missing = '/tmp/definitely-missing-batavia-byline-adjudication.json';
    const res = await loadBylineAdjudicationFile(missing, { required: true });
    expect(res.file).toBeNull();
    expect(
      res.diagnostics.some((d) => d.severity === 'error' && d.reason.includes('not found')),
    ).toBe(true);

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'byline-adj-unreadable-'));
    const p = path.join(dir, 'byline-adjudication.json');
    await fs.mkdir(p); // readFile fails with EISDIR
    const unreadable = await loadBylineAdjudicationFile(p, { required: true });
    expect(unreadable.file).toBeNull();
    expect(unreadable.diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });

  it('tolerates genuinely missing optional default adjudication file (ENOENT only)', async () => {
    const res = await loadBylineAdjudicationFile('/tmp/missing-optional-batavia-byline.json');
    expect(res.file).toBeNull();
    expect(res.diagnostics).toEqual([]);
  });

  function evidence(posts: NormalizedPost[]) {
    const preliminary = buildBylineResolution({ posts, authors: [author()], adjudications: [] });
    return { posts, refs: preliminary.report.postReferences };
  }

  it('invalidates adjudication when affected post is missing/stale', () => {
    const ev = evidence([post('en')]);
    const missingPost = validateBylineAdjudications(
      baseFile('approved', { sourceId: 'post:en:missing' }),
      [author()],
      ev.posts,
      ev.refs,
    );
    expect(missingPost[0].valid).toBe(false);
    expect(missingPost[0].applicable).toBe(false);
    expect(missingPost[0].diagnostics.some((d) => d.reason.includes('missing affected post'))).toBe(
      true,
    );

    const staleLocale = validateBylineAdjudications(
      baseFile('approved', { locale: 'es' }),
      [author()],
      ev.posts,
      ev.refs,
    );
    expect(staleLocale[0].valid).toBe(false);
    expect(staleLocale[0].diagnostics.some((d) => d.reason.includes('locale mismatch'))).toBe(true);

    const staleSlug = validateBylineAdjudications(
      baseFile('approved', { slug: 'en/blog/other' }),
      [author()],
      ev.posts,
      ev.refs,
    );
    expect(staleSlug[0].valid).toBe(false);
    expect(staleSlug[0].diagnostics.some((d) => d.reason.includes('slug mismatch'))).toBe(true);
  });

  it('invalidates adjudication on changed authorRef/authorURL/candidates', () => {
    const ev = evidence([post('en')]);
    const changedRef = validateBylineAdjudications(
      baseFile('approved', { authorRef: 'Different Person' }),
      [author()],
      ev.posts,
      ev.refs,
    );
    expect(changedRef[0].valid).toBe(false);
    expect(changedRef[0].diagnostics.some((d) => d.reason.includes('authorRef mismatch'))).toBe(
      true,
    );

    const changedUrl = validateBylineAdjudications(
      baseFile('approved', { authorURL: 'michael-rodriguez' }),
      [author()],
      ev.posts,
      ev.refs,
    );
    expect(changedUrl[0].valid).toBe(false);
    expect(changedUrl[0].diagnostics.some((d) => d.reason.includes('authorURL mismatch'))).toBe(
      true,
    );

    const changedCandidates = validateBylineAdjudications(
      baseFile('approved', { candidateSourceIds: ['author:michael-rodriguez', 'author:other'] }),
      [author()],
      ev.posts,
      ev.refs,
    );
    expect(changedCandidates[0].valid).toBe(false);
    expect(
      changedCandidates[0].diagnostics.some((d) =>
        d.reason.includes('candidateSourceIds mismatch'),
      ),
    ).toBe(true);
  });

  it('invalid target author never resolves', () => {
    const ev = evidence([post('en')]);
    const vals = validateBylineAdjudications(
      baseFile('approved', { targetSourceId: 'author:ghost', targetSlug: 'ghost' }),
      [author()],
      ev.posts,
      ev.refs,
    );
    expect(vals[0].valid).toBe(false);
    expect(vals[0].applicable).toBe(false);
    const out = buildBylineResolution({
      posts: [post('en')],
      authors: [author()],
      adjudications: vals,
    });
    expect(out.report.totals.conflictedReferences).toBe(1);
    expect(out.report.totals.adjudicationsApprovedApplied).toBe(0);
  });
});
