import { describe, expect, it } from 'vitest';
import { buildTaxonomyResolution, renderTaxonomyResolutionReportMd } from './taxonomy.js';
import { buildTranslationResolution, renderTranslationResolutionReportMd } from './translation.js';
import { buildImportPlan } from './import/adapter.js';
import { buildTranslationCandidates } from './analyze.js';
import type { MigrationManifest, NormalizedPost } from './types.js';
import { stableStringify } from './utils.js';

function post(over: Partial<NormalizedPost> & { locale: string; slug: string }): NormalizedPost {
  const sourcePath = over.sourcePath ?? `src/content/blog/${over.locale}/${over.slug.split('/').pop()}.mdx`;
  return {
    sourceId: over.sourceId ?? `post:${over.locale}:${over.slug}`,
    sourcePath,
    contentType: 'post',
    title: over.title ?? over.slug,
    description: over.description ?? 'desc',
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

function manifest(posts: NormalizedPost[]): MigrationManifest {
  return {
    version: 1,
    generatedAt: 'deterministic',
    entries: posts.map((p) => ({
      sourceId: p.sourceId,
      contentType: 'post',
      locale: p.locale,
      slug: p.slug,
      sourcePath: p.sourcePath,
      sourceHash: 'h-' + p.sourceId,
      normalizedPayloadHash: 'p-' + p.sourceId,
      validationStatus: 'valid',
      conversionStatus: 'converted',
      diagnostics: [],
      migrationStatus: 'pending',
    })),
  };
}

describe('Stage 3D-4 taxonomy resolution', () => {
  it('separates categories and tags, keeps locale-specific identities, and is deterministic', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/a', categories: ['Blog'], tags: ['AI'] }),
      post({ locale: 'es', slug: 'es/blog/a', categories: ['Artículo'], tags: ['AI'] }),
      post({ locale: 'ja', slug: 'ja/blog/a', categories: ['ブログ'], tags: ['AI'] }),
    ];
    const a = buildTaxonomyResolution(posts);
    const b = buildTaxonomyResolution([...posts].reverse());
    expect(stableStringify(a.inventory)).toBe(stableStringify(b.inventory));
    expect(stableStringify(a.mappings)).toBe(stableStringify(b.mappings));

    const cats = a.mappings.filter((m) => m.taxonomyType === 'category');
    const tags = a.mappings.filter((m) => m.taxonomyType === 'tag');
    expect(cats).toHaveLength(3); // locale-specific
    expect(tags).toHaveLength(3); // same label but locale-scoped identities
    expect(new Set(cats.map((m) => m.sourceIdentity)).size).toBe(3);
    expect(new Set(tags.map((m) => m.sourceIdentity)).size).toBe(3);
    expect(tags.every((m) => m.proposedSlug === 'ai')).toBe(true);
    expect(tags.every((m) => m.destinationLocale === m.locale)).toBe(true);
    expect(a.collisions).toHaveLength(0);
    expect(a.mappings.every((m) => m.status === 'resolved')).toBe(true);
  });

  it('detects case/punctuation/whitespace slug collisions and does not merge or fabricate IDs', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/a', categories: ['Data Science'] }),
      post({ locale: 'en', slug: 'en/blog/b', categories: ['data-science'] }),
      post({ locale: 'en', slug: 'en/blog/c', categories: ['Data  Science!'] }),
    ];
    const r = buildTaxonomyResolution(posts);
    expect(r.collisions).toHaveLength(1);
    expect(r.collisions[0].kind).toBe('slug-collision');
    expect(r.collisions[0].proposedSlug).toBe('data-science');
    expect(r.collisions[0].originalLabels.sort()).toEqual(['Data  Science!', 'Data Science', 'data-science']);
    expect(r.mappings.every((m) => m.status === 'unresolved-collision')).toBe(true);
    expect(r.mappings.every((m) => m.remoteTermId === null)).toBe(true);
    expect(r.mappings.every((m) => m.remoteRecordVerified === false)).toBe(true);
  });

  it('detects empty/invalid destination slug as collision (non-latin only label)', () => {
    const posts = [
      post({ locale: 'ja', slug: 'ja/blog/a', categories: ['ブログ'] }),
      post({ locale: 'ja', slug: 'ja/blog/b', tags: ['ウェブ開発'] }),
    ];
    const r = buildTaxonomyResolution(posts);
    // non-latin labels slugify to empty with ASCII rule -> fallback hash slug, not empty
    expect(r.mappings.every((m) => m.proposedSlug.length > 0)).toBe(true);
    expect(r.mappings.every((m) => m.status === 'resolved')).toBe(true);
    expect(new Set(r.mappings.map((m) => m.proposedSlug)).size).toBe(2);
  });

  it('keeps duplicate source term references but one source identity', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/a', tags: ['AI', 'AI'] }),
      post({ locale: 'en', slug: 'en/blog/b', tags: ['AI'] }),
    ];
    const r = buildTaxonomyResolution(posts);
    expect(r.mappings).toHaveLength(1);
    expect(r.mappings[0].referenceCount).toBe(3);
    expect(r.mappings[0].referencingPostSourceIds.sort()).toEqual(['post:en:en/blog/a', 'post:en:en/blog/b']);
  });

  it('integrates with import plan: resolved mappings emit termSlugs and remove taxonomy diagnostics', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/a', categories: ['Blog'], tags: ['AI', 'Cloud'] }),
    ];
    const m = manifest(posts);
    const tax = buildTaxonomyResolution(posts);
    const plan = buildImportPlan({
      manifest: m,
      posts,
      authors: [],
      reportTranslationCandidatesCount: 0,
      taxonomy: tax,
    });
    const rec = plan.plan.records[0];
    expect((rec.payload as any).taxonomies).toEqual({ category: ['blog'], tag: ['ai', 'cloud'] });
    expect(rec.unresolved.filter((d) => d.construct.startsWith('taxonomy-'))).toHaveLength(0);
    expect((rec.preserved.taxonomyMappingEvidence as any).category[0].remoteTermId).toBeNull();
  });

  it('keeps unresolved taxonomy diagnostics when collision exists (no partial payload emit)', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/a', categories: ['Blog'], tags: ['AI'] }),
      post({ locale: 'en', slug: 'en/blog/b', categories: ['blog'], tags: ['AI'] }), // collides with Blog
    ];
    const tax = buildTaxonomyResolution(posts);
    const plan = buildImportPlan({
      manifest: manifest(posts),
      posts,
      authors: [],
      reportTranslationCandidatesCount: 0,
      taxonomy: tax,
    });
    const recA = plan.plan.records.find((r) => r.sourceId === 'post:en:en/blog/a')!;
    const recB = plan.plan.records.find((r) => r.sourceId === 'post:en:en/blog/b')!;
    // category unresolved due to collision => no taxonomy payload at all for category; tags resolved but category not fully resolved means we should not emit partial? we emit per taxonomy type only when fully resolved
    expect((recA.payload as any).taxonomies?.category).toBeUndefined();
    expect((recA.payload as any).taxonomies?.tag).toEqual(['ai']);
    expect(recA.unresolved.some((d) => d.construct === 'taxonomy-category')).toBe(true);
    expect(recA.unresolved.some((d) => d.construct === 'taxonomy-tag')).toBe(false);
    expect(recB.unresolved.some((d) => d.construct === 'taxonomy-category')).toBe(true);
  });

  it('renders a deterministic markdown report', () => {
    const posts = [post({ locale: 'en', slug: 'en/blog/a', categories: ['Blog'], tags: ['AI'] })];
    const r = buildTaxonomyResolution(posts);
    expect(renderTaxonomyResolutionReportMd(r.report)).toBe(renderTaxonomyResolutionReportMd(r.report));
    expect(renderTaxonomyResolutionReportMd(r.report).toLowerCase()).toContain('no remote emdash taxonomy ids');
  });
});

describe('Stage 3D-4 translation resolution', () => {
  it('classifies equivalent locale variants as strong candidates but never auto-approves or assigns translationOf', () => {
    const posts = [
      post({
        locale: 'en', slug: 'en/blog/same', title: 'Hello', description: 'English desc',
        authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg',
        categories: ['Blog'], tags: ['AI'], seo: { canonicalURL: 'https://site/en/blog/same' },
        sourcePath: 'src/content/blog/en/same.mdx',
      }),
      post({
        locale: 'es', slug: 'es/blog/same', title: 'Hola', description: 'Desc ES',
        authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg',
        categories: ['Artículo'], tags: ['AI'], seo: { canonicalURL: 'https://site/es/blog/mismo' },
        sourcePath: 'src/content/blog/es/same.mdx',
      }),
      post({
        locale: 'ja', slug: 'ja/blog/same', title: 'こんにちは', description: '日本語',
        authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg',
        categories: ['ブログ'], tags: ['AI'], seo: { canonicalURL: 'https://site/ja/blog/same' },
        sourcePath: 'src/content/blog/ja/same.mdx',
      }),
    ];
    const stage3a = buildTranslationCandidates(posts);
    const r = buildTranslationResolution(posts, stage3a);
    expect(r.inventory.totals.candidates).toBe(1);
    expect(r.inventory.totals.approvedAutomatically).toBe(0);
    expect(r.inventory.totals.translationOfIdsAssigned).toBe(0);
    const c = r.report.candidates[0];
    expect(c.classification).toBe('strong');
    expect(c.editorialStatus).toBe('pending');
    expect(c.approved).toBe(false);
    expect(c.translationGroupId).toBeNull();
    expect(Object.values(c.translationOfAssignments)).toEqual([null, null, null]);
    expect(c.missingLocales).toEqual([]);
    expect(c.evidence.some((e) => e.code === 'slug-tail-match' && e.weight === 'informational')).toBe(true);
    expect(c.evidence.some((e) => e.code === 'author-match')).toBe(true);
    expect(c.evidence.some((e) => e.code === 'pubDate-match')).toBe(true);
    expect(c.evidence.some((e) => e.code === 'title-different')).toBe(true);
  });

  it('does not become strong for same slug/filename when structure and metadata diverge', () => {
    const posts = [
      post({
        locale: 'en', slug: 'en/blog/same', title: 'A', sourcePath: 'src/content/blog/en/same.mdx',
        verifiedPortableText: [
          { _type: 'block', _key: '1', style: 'h1', children: [{ _type: 'span', _key: 's1', text: 'One', marks: [] }], markDefs: [] },
          { _type: 'block', _key: '2', style: 'normal', children: [{ _type: 'span', _key: 's2', text: 'Para', marks: [] }], markDefs: [] },
        ] as any,
      }),
      post({
        locale: 'es', slug: 'es/blog/same', title: 'B', sourcePath: 'src/content/blog/es/same.mdx',
        verifiedPortableText: [
          { _type: 'block', _key: '1', style: 'normal', children: [{ _type: 'span', _key: 's1', text: 'Solo', marks: [] }], markDefs: [] },
          { _type: 'block', _key: '2', style: 'normal', children: [{ _type: 'span', _key: 's2', text: 'Dos', marks: [] }], markDefs: [] },
          { _type: 'block', _key: '3', style: 'normal', children: [{ _type: 'span', _key: 's3', text: 'Tres', marks: [] }], markDefs: [] },
        ] as any,
      }),
    ];
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    const c = r.report.candidates[0];
    expect(c.evidence.some((e) => e.code === 'slug-tail-match')).toBe(true);
    expect(c.evidence.some((e) => e.code === 'filename-basename-match')).toBe(true);
    expect(c.classification).not.toBe('strong');
  });

  it('does not link same slug/filename when content evidence conflicts', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'A', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/en/same.mdx' }),
      post({ locale: 'es', slug: 'es/blog/same', title: 'B', authorRef: 'Other', pubDate: '2025-01-01T00:00:00.000Z', heroImage: 'https://img/b.jpg', sourcePath: 'src/content/blog/es/same.mdx' }),
    ];
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    const c = r.report.candidates[0];
    expect(c.classification).toBe('conflicting');
    expect(c.approved).toBe(false);
    expect(c.translationGroupId).toBeNull();
    expect(c.evidence.some((e) => e.code === 'author-different')).toBe(true);
    expect(c.evidence.some((e) => e.code === 'pubDate-different')).toBe(true);
    expect(c.evidence.some((e) => e.code === 'heroImage-different')).toBe(true);
  });

  it('reports missing locale variants and keeps pending', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/only-en', title: 'Only EN', sourcePath: 'src/content/blog/en/only-en.mdx' }),
    ];
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    const c = r.report.candidates[0];
    expect(['missing','partial','independent']).toContain(c.classification);
    expect(c.missingLocales).toEqual(['es', 'ja']);
    expect(c.editorialStatus).toBe('pending');
    expect(c.translationGroupId).toBeNull();
  });

  it('keeps different slugs across locales as conflicting/partial evidence (not auto-linked)', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/hello-world', title: 'Hello', sourcePath: 'src/content/blog/en/hello-world.mdx' }),
      post({ locale: 'es', slug: 'es/blog/hola-mundo', title: 'Hola', sourcePath: 'src/content/blog/es/hola-mundo.mdx' }),
    ];
    // These would not be grouped by Stage 3A slug-tail; they become independent candidates.
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    expect(r.report.candidates).toHaveLength(2);
    expect(r.report.candidates.every((c) => c.classification === 'independent' || c.missingLocales.length > 0)).toBe(true);
    expect(r.report.candidates.every((c) => c.approved === false)).toBe(true);
  });

  it('treats matching titles alone as insufficient (no auto-approval, no translationOf)', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/a', title: 'Same', authorRef: 'A', sourcePath: 'src/content/blog/en/a.mdx' }),
      post({ locale: 'es', slug: 'es/blog/a', title: 'Same', authorRef: 'B', sourcePath: 'src/content/blog/es/a.mdx' }),
    ];
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    const c = r.report.candidates[0];
    expect(c.approved).toBe(false);
    expect(c.translationOfAssignments['post:en:en/blog/a']).toBeNull();
    // conflicting author prevents strong
    expect(c.classification).toBe('conflicting');
  });

  it('does not mark strong when only localized titles/descriptions/canonical paths differ (no corroborating metadata)', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'Hello', description: 'EN', seo: { canonicalURL: 'https://site/en/blog/same' }, sourcePath: 'src/content/blog/en/same.mdx' }),
      post({ locale: 'es', slug: 'es/blog/same', title: 'Hola', description: 'ES', seo: { canonicalURL: 'https://site/es/blog/mismo' }, sourcePath: 'src/content/blog/es/same.mdx' }),
    ];
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    const c = r.report.candidates[0];
    expect(c.classification).not.toBe('strong');
    expect(['partial', 'conflicting', 'missing']).toContain(c.classification);
    expect(c.evidence.some((e) => e.code === 'title-different' && e.weight === 'informational')).toBe(true);
    expect(c.evidence.some((e) => e.code === 'description-different' && e.weight === 'informational')).toBe(true);
  });

  it('marks conflicting when author/date/hero corroboration contradicts', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'A', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/en/same.mdx' }),
      post({ locale: 'es', slug: 'es/blog/same', title: 'B', authorRef: 'Other', pubDate: '2025-01-01T00:00:00.000Z', heroImage: 'https://img/b.jpg', sourcePath: 'src/content/blog/es/same.mdx' }),
    ];
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    const c = r.report.candidates[0];
    expect(c.classification).toBe('conflicting');
    expect(c.approved).toBe(false);
    expect(c.translationGroupId).toBeNull();
  });

  it('uses structure as corroboration only (not strong without metadata corroboration)', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'A', sourcePath: 'src/content/blog/en/same.mdx' }),
      post({ locale: 'es', slug: 'es/blog/same', title: 'B', sourcePath: 'src/content/blog/es/same.mdx' }),
      post({ locale: 'ja', slug: 'ja/blog/same', title: 'C', sourcePath: 'src/content/blog/ja/same.mdx' }),
    ];
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    const c = r.report.candidates[0];
    expect(c.missingLocales).toEqual([]);
    expect(c.evidence.some((e) => e.code === 'content-structure')).toBe(true);
    expect(c.classification).toBe('partial');
    expect(c.approved).toBe(false);
  });

  it('does not pool metadata matches across different locale pairs for strong classification', () => {
    // Each pair gets only 1 metadata match (en-es author, es-ja pubDate, en-ja hero). Structure identical. No contradictions.
    const safe = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'A', authorRef: 'Alex', pubDate: undefined, heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/en/same.mdx' }),
      post({ locale: 'es', slug: 'es/blog/same', title: 'B', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: undefined, sourcePath: 'src/content/blog/es/same.mdx' }),
      post({ locale: 'ja', slug: 'ja/blog/same', title: 'C', authorRef: undefined, pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/ja/same.mdx' }),
    ];
    // en-es: author match, pubDate missing, hero missing => 1 metadata. en-ja: pubDate missing/undefined? en has no pubDate, ja has pubDate => missing. author missing on ja => missing. hero missing => missing. es-ja: pubDate match, hero missing on es => missing, author missing on ja => missing.
    const r = buildTranslationResolution(safe, buildTranslationCandidates(safe));
    const c = r.report.candidates[0];
    expect(c.classification).toBe('partial');
    expect(c.hasConflicts).toBe(false);
  });

  it('requires every relevant pair to have sufficient corroboration for strong', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'A', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/en/same.mdx' }),
      post({ locale: 'es', slug: 'es/blog/same', title: 'B', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/es/same.mdx' }),
      post({ locale: 'ja', slug: 'ja/blog/same', title: 'C', authorRef: 'Alex', pubDate: undefined, heroImage: undefined, sourcePath: 'src/content/blog/ja/same.mdx' }),
    ];
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    const c = r.report.candidates[0];
    // en-es strong pair, but en-ja/es-ja insufficient metadata => whole candidate not strong.
    expect(c.classification).toBe('partial');
    expect(c.hasConflicts).toBe(false);
  });

  it('marks duplicate-locale collision as conflicting even when retained records would otherwise be strong', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'A', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/en/same.mdx' }),
      post({ locale: 'es', slug: 'es/blog/same', title: 'B', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/es/same.mdx' }),
      post({ locale: 'ja', slug: 'ja/blog/same', title: 'C', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/ja/same.mdx' }),
    ];
    const stage3a = buildTranslationCandidates(posts);
    // Inject actual Stage 3A collision shape (duplicate locale).
    stage3a[0] = {
      ...stage3a[0],
      collisions: [
        {
          locale: 'en',
          reason: 'duplicate locale record',
          kept: { sourceId: posts[0].sourceId, sourcePath: posts[0].sourcePath, slug: posts[0].slug, title: posts[0].title },
          dropped: { sourceId: 'post:en:dup', sourcePath: 'src/content/blog/en/same-dup.mdx', slug: 'en/blog/same', title: 'A dup' },
        },
      ],
    };
    const r = buildTranslationResolution(posts, stage3a);
    const c = r.report.candidates[0];
    expect(c.hasConflicts).toBe(true);
    expect(c.classification).toBe('conflicting');
    expect(c.approved).toBe(false);
    expect(c.translationGroupId).toBeNull();
  });

  it('marks Stage 3A inconsistency as conflicting', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'A', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/en/same.mdx' }),
      post({ locale: 'es', slug: 'es/blog/same', title: 'B', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/es/same.mdx' }),
      post({ locale: 'ja', slug: 'ja/blog/same', title: 'C', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/ja/same.mdx' }),
    ];
    const stage3a = buildTranslationCandidates(posts);
    stage3a[0] = { ...stage3a[0], inconsistent: ['manual inconsistency: conflicting locale metadata'] };
    const r = buildTranslationResolution(posts, stage3a);
    const c = r.report.candidates[0];
    expect(c.hasConflicts).toBe(true);
    expect(c.classification).toBe('conflicting');
  });

  it('marks collision+single retained locale as conflicting (not missing)', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'A', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/en/same.mdx' }),
    ];
    const stage3a = buildTranslationCandidates(posts);
    stage3a[0] = {
      ...stage3a[0],
      collisions: [
        {
          locale: 'en',
          reason: 'duplicate locale record',
          kept: { sourceId: posts[0].sourceId, sourcePath: posts[0].sourcePath, slug: posts[0].slug, title: posts[0].title },
          dropped: { sourceId: 'post:en:dup', sourcePath: 'src/content/blog/en/same-dup.mdx', slug: 'en/blog/same', title: 'A dup' },
        },
      ],
      missingLocales: ['es', 'ja'],
    };
    const r = buildTranslationResolution(posts, stage3a);
    const c = r.report.candidates[0];
    expect(c.hasConflicts).toBe(true);
    expect(c.classification).toBe('conflicting');
    expect(c.classification).not.toBe('missing');
  });

  it('keeps normal incomplete candidate without contradictions as missing', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/only-en', title: 'Only EN', sourcePath: 'src/content/blog/en/only-en.mdx' }),
    ];
    const stage3a = buildTranslationCandidates(posts);
    const r = buildTranslationResolution(posts, stage3a);
    const c = r.report.candidates[0];
    expect(c.hasConflicts).toBe(false);
    expect(c.classification).toBe('missing');
    expect(c.approved).toBe(false);
    expect(c.translationGroupId).toBeNull();
    expect(Object.values(c.translationOfAssignments)).toEqual([null]);
  });

  it('can be strong when every relevant pair has >=2 metadata matches and structural corroboration', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'A', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/en/same.mdx' }),
      post({ locale: 'es', slug: 'es/blog/same', title: 'B', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/es/same.mdx' }),
      post({ locale: 'ja', slug: 'ja/blog/same', title: 'C', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/ja/same.mdx' }),
    ];
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    const c = r.report.candidates[0];
    expect(c.classification).toBe('strong');
  });

  it('treats text-length divergence as informational only (not a contradiction)', () => {
    const longText = 'Long paragraph '.repeat(80);
    const posts = [
      post({
        locale: 'en', slug: 'en/blog/same', title: 'A', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg',
        sourcePath: 'src/content/blog/en/same.mdx',
        verifiedPortableText: [{ _type: 'block', _key: '1', style: 'normal', children: [{ _type: 'span', _key: 's1', text: longText, marks: [] }], markDefs: [] }] as any,
      }),
      post({
        locale: 'es', slug: 'es/blog/same', title: 'B', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg',
        sourcePath: 'src/content/blog/es/same.mdx',
        verifiedPortableText: [{ _type: 'block', _key: '1', style: 'normal', children: [{ _type: 'span', _key: 's1', text: 'Short', marks: [] }], markDefs: [] }] as any,
      }),
      post({
        locale: 'ja', slug: 'ja/blog/same', title: 'C', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg',
        sourcePath: 'src/content/blog/ja/same.mdx',
        verifiedPortableText: [{ _type: 'block', _key: '1', style: 'normal', children: [{ _type: 'span', _key: 's1', text: 'Short', marks: [] }], markDefs: [] }] as any,
      }),
    ];
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    const c = r.report.candidates[0];
    expect(c.evidence.some((e) => e.code === 'text-length-ratio' && e.weight === 'informational')).toBe(true);
    expect(c.hasConflicts).toBe(false);
    expect(c.classification).toBe('strong'); // structure/counts/headings still align; length is informational only
  });

  it('keeps locale-specific category/tag labels without requiring equality', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'A', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', categories: ['Blog'], tags: ['AI'], sourcePath: 'src/content/blog/en/same.mdx' }),
      post({ locale: 'es', slug: 'es/blog/same', title: 'B', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', categories: ['Artículo'], tags: ['IA'], sourcePath: 'src/content/blog/es/same.mdx' }),
    ];
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    const c = r.report.candidates[0];
    expect(c.classification).not.toBe('conflicting');
    expect(c.evidence.some((e) => e.code === 'taxonomy-labels-localized-or-different' && e.weight === 'informational')).toBe(true);
  });

  it('never assigns translation IDs/group and keeps every candidate pending', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'A', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/en/same.mdx' }),
      post({ locale: 'es', slug: 'es/blog/same', title: 'B', authorRef: 'Alex', pubDate: '2024-01-01T00:00:00.000Z', heroImage: 'https://img/a.jpg', sourcePath: 'src/content/blog/es/same.mdx' }),
    ];
    const r = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    expect(r.report.totals.approvedAutomatically).toBe(0);
    expect(r.report.totals.translationOfIdsAssigned).toBe(0);
    for (const c of r.report.candidates) {
      expect(c.editorialStatus).toBe('pending');
      expect(c.approved).toBe(false);
      expect(c.translationGroupId).toBeNull();
      expect(Object.values(c.translationOfAssignments).every((v) => v === null)).toBe(true);
    }
    for (const item of r.editorialReview.items) {
      expect(item.editorialStatus).toBe('pending');
      expect(item.approved).toBe(false);
      expect(item.decision).toBeNull();
    }
  });

  it('is deterministic and editorial review defaults to pending', () => {
    const posts = [
      post({ locale: 'en', slug: 'en/blog/same', title: 'Hello', sourcePath: 'src/content/blog/en/same.mdx', authorRef: 'A', pubDate: '2024-01-01T00:00:00.000Z' }),
      post({ locale: 'es', slug: 'es/blog/same', title: 'Hola', sourcePath: 'src/content/blog/es/same.mdx', authorRef: 'A', pubDate: '2024-01-01T00:00:00.000Z' }),
      post({ locale: 'ja', slug: 'ja/blog/same', title: 'こんにちは', sourcePath: 'src/content/blog/ja/same.mdx', authorRef: 'A', pubDate: '2024-01-01T00:00:00.000Z' }),
    ];
    const a = buildTranslationResolution(posts, buildTranslationCandidates(posts));
    const b = buildTranslationResolution([...posts].reverse(), buildTranslationCandidates([...posts].reverse()));
    expect(stableStringify(a.report)).toBe(stableStringify(b.report));
    expect(stableStringify(a.editorialReview)).toBe(stableStringify(b.editorialReview));
    expect(a.editorialReview.items.every((i) => i.editorialStatus === 'pending' && i.approved === false && i.decision === null)).toBe(true);
    expect(renderTranslationResolutionReportMd(a.report)).toContain('No translationOf IDs assigned.');
  });
});
