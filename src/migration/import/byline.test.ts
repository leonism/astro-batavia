import { describe, expect, it } from 'vitest';
import {
  BYLINE_SLUG_PATTERN,
  buildBylineResolution,
  renderBylineResolutionReportMd,
  slugifyAuthorName,
  type BylineResolutionResult,
} from './byline.js';
import { buildImportPlan } from './adapter.js';
import type { NormalizedAuthor, NormalizedPost } from '../types.js';

function author(over: Partial<NormalizedAuthor> & { slug: string; name: string }): NormalizedAuthor {
  const sourcePath = over.sourcePath ?? `src/content/authors/${over.slug}.md`;
  return {
    sourceId: `author:${over.slug}`,
    sourcePath,
    contentType: 'author',
    bio: '',
    bioPortableText: [],
    bioIntermediateNodes: [],
    bodyPortableText: [],
    bodyIntermediateNodes: [],
    social: {},
    sameAs: [],
    unknownFrontmatter: {},
    ...over,
  };
}

function post(over: Partial<NormalizedPost> & { slug: string; authorRef?: string }): NormalizedPost {
  const locale = over.locale ?? 'en';
  const sourcePath = over.sourcePath ?? `src/content/blog/${locale}/${over.slug}.mdx`;
  return {
    sourceId: `post:${locale}:${over.slug}`,
    sourcePath,
    contentType: 'post',
    locale,
    title: over.slug,
    draft: false,
    categories: [],
    tags: [],
    keywords: [],
    seo: {},
    faqs: [],
    verifiedPortableText: [],
    intermediateNodes: [],
    unknownFrontmatter: {},
    ...over,
  };
}

function allRefs(r: BylineResolutionResult) {
  return r.report.postReferences;
}

describe('byline resolution (Stage 3D-2)', () => {
  it('resolves explicit author slug reference exactly', () => {
    const r = buildBylineResolution({
      authors: [author({ slug: 'jane-doe', name: 'Jane Doe' })],
      posts: [post({ slug: 'a', authorRef: 'jane-doe' })],
    });
    const ref = allRefs(r)[0];
    expect(ref.resolutionStatus).toBe('resolved');
    expect(ref.importResolvable).toBe(true);
    expect(ref.resolvedSourceId).toBe('author:jane-doe');
    expect(ref.destinationBylineSlug).toBe('jane-doe');
    expect(ref.evidence.join(' ')).toContain('exact match to author source slug');
  });

  it('resolves explicit identifier (display name) matching existing profile', () => {
    const r = buildBylineResolution({
      authors: [author({ slug: 'jane-doe', name: 'Jane Doe' })],
      posts: [post({ slug: 'a', authorRef: '  jane doe ', authorURL: 'https://x/authors/jane-doe' })],
    });
    const ref = allRefs(r)[0];
    expect(ref.resolutionStatus).toBe('resolved');
    expect(ref.resolvedSourceId).toBe('author:jane-doe');
    expect(ref.evidence.some((e) => e.includes('exact (case-insensitive NFC) match'))).toBe(true);
    expect(ref.evidence.some((e) => e.includes('corroborates'))).toBe(true);
  });

  it('uses verified canonical content-model rule as last tier without guessed similarity', () => {
    expect(slugifyAuthorName('José Álvarez')).toBe('jose-alvarez');
    const r = buildBylineResolution({
      authors: [author({ slug: 'jose-alvarez', name: 'José Álvarez' })],
      posts: [post({ slug: 'a', authorRef: 'Jose Alvarez' })],
    });
    expect(allRefs(r)[0].resolutionStatus).toBe('resolved');
    expect(allRefs(r)[0].resolvedSourceId).toBe('author:jose-alvarez');

    const bad = buildBylineResolution({
      authors: [author({ slug: 'jose-alvarez', name: 'José Álvarez' })],
      posts: [post({ slug: 'b', authorRef: 'J. Alvarez' })],
    });
    expect(allRefs(bad)[0].resolutionStatus).toBe('missing');
    expect(allRefs(bad)[0].importResolvable).toBe(false);
  });

  it('never resolves by filename/locale alone and preserves locale distinctions', () => {
    const r = buildBylineResolution({
      authors: [
        author({ slug: 'jane-doe', name: 'Jane Doe', locale: 'ja', sourcePath: 'src/content/authors/jane-doe.md' }),
        author({ slug: 'jane-doe-en', name: 'Jane Doe', locale: 'en', sourcePath: 'src/content/authors/jane-doe-en.md' }),
      ],
      posts: [
        post({ slug: 'ja-post', locale: 'ja', authorRef: 'Jane Doe' }),
        post({ slug: 'en-post', locale: 'en', authorRef: 'Jane Doe' }),
        post({ slug: 'es-post', locale: 'es', authorRef: 'Jane Doe' }),
      ],
    });
    const bySlug = Object.fromEntries(allRefs(r).map((p) => [p.slug, p]));
    expect(bySlug['ja-post'].resolutionStatus).toBe('resolved');
    expect(bySlug['ja-post'].resolvedSourceId).toBe('author:jane-doe');
    expect(bySlug['en-post'].resolutionStatus).toBe('resolved');
    expect(bySlug['en-post'].resolvedSourceId).toBe('author:jane-doe-en');
    // no compatible locale -> never fall back to another locale
    expect(bySlug['es-post'].resolutionStatus).toBe('missing');
    expect(bySlug['es-post'].resolvedSourceId).toBeNull();
  });

  it('reports missing author refs and posts without authorRef', () => {
    const r = buildBylineResolution({
      authors: [author({ slug: 'jane-doe', name: 'Jane Doe' })],
      posts: [
        post({ slug: 'missing', authorRef: 'Nobody' }),
        post({ slug: 'none' }),
      ],
    });
    expect(r.report.totals.missingReferences).toBe(1);
    expect(r.report.totals.postsWithoutAuthorRef).toBe(1);
    expect(r.report.totals.unresolvedReferences).toBe(2);
    expect(r.report.diagnostics.map((d) => d.construct)).toEqual(
      expect.arrayContaining(['byline-reference-missing', 'byline-post-missing-author-ref']),
    );
  });

  it('detects ambiguous refs on duplicate display names and never chooses', () => {
    const r = buildBylineResolution({
      authors: [
        author({ slug: 'jane-one', name: 'Jane Doe' }),
        author({ slug: 'jane-two', name: 'Jane Doe' }),
      ],
      posts: [post({ slug: 'a', authorRef: 'Jane Doe' })],
    });
    const ref = allRefs(r)[0];
    expect(ref.resolutionStatus).toBe('ambiguous');
    expect(ref.resolvedSourceId).toBeNull();
    expect(ref.importResolvable).toBe(false);
    expect(ref.candidateSourceIds).toEqual(['author:jane-one', 'author:jane-two']);
    expect(r.report.totals.duplicateDisplayNames).toBe(1);
    expect(r.report.diagnostics.some((d) => d.construct === 'byline-reference-ambiguous')).toBe(true);
  });

  it('detects duplicate source identities and duplicate destination slugs without mapping them', () => {
    const r = buildBylineResolution({
      authors: [
        author({ slug: 'same-slug', name: 'One', sourceId: 'author:shared', sourcePath: 'src/content/authors/a.md' }),
        author({ slug: 'same-slug', name: 'Two', sourceId: 'author:shared', sourcePath: 'src/content/authors/b.md' }),
        author({ slug: 'other', name: 'Other', sourceId: 'author:dup-id', sourcePath: 'src/content/authors/c.md' }),
        author({ slug: 'other2', name: 'Other2', sourceId: 'author:dup-id', sourcePath: 'src/content/authors/d.md' }),
      ],
      posts: [],
    });
    expect(r.report.totals.duplicateDestinationSlugs).toBe(1);
    expect(r.report.totals.duplicateSourceIdentities).toBe(2);
    expect(r.manifest.entries.every((e) => e.destination.payload === null)).toBe(true);
    expect(r.manifest.entries.every((e) => e.resolutionStatus === 'invalid')).toBe(true);
    expect(r.report.diagnostics.some((d) => d.construct === 'byline-duplicate-destination-slug')).toBe(true);
    expect(r.report.diagnostics.some((d) => d.construct === 'byline-duplicate-source-identity')).toBe(true);
  });

  it('detects orphaned profiles and multiple posts per author', () => {
    const r = buildBylineResolution({
      authors: [
        author({ slug: 'jane-doe', name: 'Jane Doe' }),
        author({ slug: 'orphan', name: 'Orphan Author' }),
      ],
      posts: [
        post({ slug: 'p1', authorRef: 'Jane Doe' }),
        post({ slug: 'p2', locale: 'es', authorRef: 'Jane Doe' }),
      ],
    });
    expect(r.report.totals.orphanedAuthorProfiles).toBe(1);
    expect(r.report.orphanedProfiles[0].sourcePath).toBe('src/content/authors/orphan.md');
    const jane = r.manifest.entries.find((e) => e.sourceSlug === 'jane-doe')!;
    expect(jane.referencingPosts).toHaveLength(2);
    expect(jane.resolutionStatus).toBe('resolved');
    const orphan = r.manifest.entries.find((e) => e.sourceSlug === 'orphan')!;
    expect(orphan.orphaned).toBe(true);
    expect(orphan.resolutionStatus).toBe('unreferenced');
    expect(r.report.diagnostics.some((d) => d.construct === 'byline-orphaned-profile')).toBe(true);
  });

  it('reports conflicting authorURL metadata and blocks resolution', () => {
    const r = buildBylineResolution({
      authors: [author({ slug: 'michael-rodriguez', name: 'Michael Rodriguez' })],
      posts: [
        post({
          slug: 'conflict',
          authorRef: 'Michael Rodriguez',
          authorURL: 'https://astro-batavia.pages.dev/authors/dr-michael-rodriguez',
        }),
      ],
    });
    const ref = allRefs(r)[0];
    expect(ref.resolutionStatus).toBe('conflict');
    expect(ref.importResolvable).toBe(false);
    expect(ref.resolvedSourceId).toBeNull();
    expect(ref.destinationBylineSlug).toBeNull();
    expect(r.report.totals.conflictedReferences).toBe(1);
    expect(r.report.conflicts.some((c) => c.kind === 'author-url-slug-mismatch')).toBe(true);
    expect(r.report.diagnostics.some((d) => d.construct === 'byline-author-url-conflict')).toBe(true);
    const entry = r.manifest.entries[0];
    expect(entry.resolutionStatus).toBe('resolved'); // profile itself mapped, post ref blocked
    expect(entry.conflicts.some((c) => c.kind === 'author-url-slug-mismatch')).toBe(true);
  });

  it('maps verified fields, omits unsupported/inferred fields, preserves metadata', () => {
    const r = buildBylineResolution({
      authors: [
        author({
          slug: 'jane-doe',
          name: 'Jane Doe',
          bio: 'Bio',
          avatar: '/avatar.png',
          role: 'Editor',
          social: { twitter: 'https://x.com/jane' },
          sameAs: ['https://jane.example'],
          bodyMarkdown: 'Long bio',
        }),
      ],
      posts: [post({ slug: 'a', authorRef: 'Jane Doe' })],
    });
    const entry = r.manifest.entries[0];
    expect(entry.destination.payload).toEqual({
      slug: 'jane-doe',
      displayName: 'Jane Doe',
      bio: 'Bio',
    });
    expect(entry.destination.payload).not.toHaveProperty('isGuest');
    expect(entry.destination.payload).not.toHaveProperty('userId');
    expect(entry.destination.payload).not.toHaveProperty('avatarMediaId');
    expect(entry.destination.payload).not.toHaveProperty('translationOf');
    expect(entry.unsupportedMetadata.map((m) => m.field)).toEqual(
      expect.arrayContaining(['avatar', 'social', 'sameAs', 'role', 'bodyMarkdown']),
    );
    expect(entry.unresolvedFields.map((f) => f.field)).toEqual(
      expect.arrayContaining(['avatarMediaId', 'locale']),
    );
    expect(entry.destination.collection).toBe('bylines');
    expect(BYLINE_SLUG_PATTERN.test(entry.destination.slug!)).toBe(true);
  });

  it('produces deterministic mapping manifest and report regardless of input order', () => {
    const authors = [
      author({ slug: 'b', name: 'B' }),
      author({ slug: 'a', name: 'A' }),
    ];
    const posts = [
      post({ slug: 'p2', authorRef: 'B' }),
      post({ slug: 'p1', authorRef: 'A' }),
    ];
    const r1 = buildBylineResolution({ authors, posts });
    const r2 = buildBylineResolution({ authors: [...authors].reverse(), posts: [...posts].reverse() });
    expect(r1).toEqual(r2);
    expect(JSON.stringify(r1)).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
    expect(renderBylineResolutionReportMd(r1.report)).toContain('Byline Resolution Report');
  });

  it('bylines are never treated as auth accounts', () => {
    const r = buildBylineResolution({
      authors: [author({ slug: 'jane-doe', name: 'Jane Doe' })],
      posts: [post({ slug: 'a', authorRef: 'Jane Doe' })],
    });
    const payload = r.manifest.entries[0].destination.payload!;
    expect(Object.keys(payload).sort()).toEqual(['bio', 'displayName', 'slug']);
    expect(JSON.stringify(r)).not.toMatch(/userId"\s*:\s*"/);
    expect(r.manifest.entries[0].evidence.join(' ')).toContain('bylineCreateBody.userId omitted');
  });

  it('integrates with buildImportPlan: resolved refs drop authorRef diagnostic, conflicts stay', () => {
    const authors = [
      author({ slug: 'jane-doe', name: 'Jane Doe', bio: 'Bio' }),
      author({ slug: 'michael-rodriguez', name: 'Michael Rodriguez', bio: 'Bio' }),
    ];
    const posts = [
      post({ slug: 'ok', authorRef: 'Jane Doe', authorURL: 'https://x/authors/jane-doe' }),
      post({
        slug: 'conflict',
        authorRef: 'Michael Rodriguez',
        authorURL: 'https://x/authors/dr-michael-rodriguez',
      }),
    ];
    const manifest = {
      version: 1 as const,
      generatedAt: 'deterministic' as const,
      entries: [
        ...authors.map((a) => ({
          sourceId: a.sourceId,
          contentType: 'author' as const,
          slug: a.slug,
          sourcePath: a.sourcePath,
          sourceHash: 'h',
          normalizedPayloadHash: 'h',
          validationStatus: 'valid' as const,
          conversionStatus: 'converted' as const,
          diagnostics: [],
          migrationStatus: 'pending' as const,
        })),
        ...posts.map((p) => ({
          sourceId: p.sourceId,
          contentType: 'post' as const,
          locale: p.locale,
          slug: p.slug,
          sourcePath: p.sourcePath,
          sourceHash: 'h',
          normalizedPayloadHash: 'h',
          validationStatus: 'valid' as const,
          conversionStatus: 'converted' as const,
          diagnostics: [],
          migrationStatus: 'pending' as const,
        })),
      ],
    };
    const r = buildImportPlan({
      manifest,
      posts,
      authors,
      reportTranslationCandidatesCount: 0,
    });
    const okRec = r.plan.records.find((x) => x.sourcePath.endsWith('/ok.mdx'))!;
    expect(okRec.unresolved.some((d) => d.construct === 'authorRef')).toBe(false);
    expect((okRec.preserved.bylineResolution as any).importResolvable).toBe(true);
    const conflictRec = r.plan.records.find((x) => x.sourcePath.endsWith('/conflict.mdx'))!;
    expect(conflictRec.unresolved.some((d) => d.construct === 'authorRef')).toBe(true);
    expect((conflictRec.preserved.bylineResolution as any).importResolvable).toBe(false);
    expect(r.byline.report.importPlanImpact).toMatchObject({
      authorRefReferences: 2,
      authorRefDiagnosticsBefore: 2,
      authorRefDiagnosticsAfter: 1,
      authorRefDiagnosticsResolved: 1,
      importReadyAfter: 0,
    });
    const before = r.byline.report.importPlanImpact!;
    expect(before.totalUnresolvedDiagnosticsAfter).toBe(before.totalUnresolvedDiagnosticsBefore - 1);
  });
});
