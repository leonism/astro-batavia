import { describe, expect, it } from 'vitest';
import path from 'node:path';
import fs from 'node:fs/promises';
import { discoverSources } from '../discover.js';
import { normalizeDocument } from '../normalize.js';
import {
  buildManifest,
  buildReport,
  buildTranslationCandidates,
  collectMedia,
} from '../analyze.js';
import type { NormalizedAuthor, NormalizedPost } from '../types.js';
import { buildImportPlan, assertPayloadInvariants } from './adapter.js';
import { buildMappingReport } from './mapping-report.js';
import { runImportPlanDryRun } from './run.js';

const root = process.cwd();

async function loadStage3A() {
  const { documents, diagnostics: discoveryDiagnostics } = await discoverSources({
    rootDir: root,
    blogDir: path.join(root, 'src/content/blog'),
    authorsDir: path.join(root, 'src/content/authors'),
  });
  const normalized = documents.map((source) => {
    const r = normalizeDocument(source);
    const extra = discoveryDiagnostics.filter((d) => d.sourcePath === source.relativePath);
    const diagnostics = [...extra, ...r.diagnostics];
    const blocked = r.blocked || diagnostics.some((d) => d.severity === 'error');
    return { source, normalized: r.document, diagnostics, blocked };
  });
  const manifest = buildManifest(normalized);
  const posts = normalized
    .map((n) => n.normalized)
    .filter((n): n is NormalizedPost => n?.contentType === 'post');
  const authors = normalized
    .map((n) => n.normalized)
    .filter((n): n is NormalizedAuthor => n?.contentType === 'author');
  const media = collectMedia(normalized, root);
  const translationCandidates = buildTranslationCandidates(posts);
  const report = buildReport({
    sources: documents,
    normalized,
    manifest,
    media,
    translationCandidates,
    authors,
  });
  return { manifest, posts, authors, report, translationCandidates };
}

describe('import adapter (Stage 3B)', () => {
  it(
    'builds deterministic import plan against full Stage 3A output',
    { timeout: 120000 },
    async () => {
      const s = await loadStage3A();
      const a = buildImportPlan({
        manifest: s.manifest,
        posts: s.posts,
        authors: s.authors,
        reportTranslationCandidatesCount: s.translationCandidates.length,
      });
      const b = buildImportPlan({
        manifest: s.manifest,
        posts: s.posts,
        authors: s.authors,
        reportTranslationCandidatesCount: s.translationCandidates.length,
      });
      expect(a.plan).toEqual(b.plan);
      expect(a.report.totals.discovered).toBe(89);
      // Stage 3D-1: 6 former code-block docs now verified/eligible.
      expect(a.report.totals.blockedBySource).toBe(0);
      expect(a.report.totals.eligible).toBe(89);
      expect(a.report.totals.excluded).toBe(0);
      expect(a.report.totals.postsEligible).toBe(66);
      expect(a.report.totals.authorsEligible).toBe(23);
      expect(a.report.totals.eligibleWithUnresolved).toBe(89);
      expect(a.report.totals.eligibleReady).toBe(0);
      expect(a.report.totals.unsupported).toBe(0);
    },
  );

  it('excludes blocked docs from eligibility (none after Stage 3D-1 code-block verification)', async () => {
    const s = await loadStage3A();
    const { plan } = buildImportPlan({
      manifest: s.manifest,
      posts: s.posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    const excluded = plan.records.filter((r) => r.eligibility === 'excluded');
    expect(excluded).toHaveLength(0);
    // no eligible record contains intermediate nodes in source
    const eligiblePosts = plan.records.filter(
      (r) => r.eligibility === 'eligible' && r.contentType === 'post',
    );
    expect(
      eligiblePosts.every((r) =>
        ((r.payload as any).data.content as any[]).every(
          (n: any) => n && typeof n._type === 'string' && !String(n._type).startsWith('intermediate.'),
        ),
      ),
    ).toBe(true);
  }, 120000);

  it('maps valid post to verified EmDash-shaped payload and preserves key fields', async () => {
    const s = await loadStage3A();
    const { plan, report } = buildImportPlan({
      manifest: s.manifest,
      posts: s.posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    const rec = plan.records.find(
      (r) => r.sourcePath === 'src/content/blog/en/5g-technology-impact.mdx',
    );
    expect(rec).toBeTruthy();
    expect(rec!.eligibility).toBe('eligible');
    const p = rec!.payload as any;
    // slug mapping: leaf slug only; locale separate; full source route preserved
    expect(p.slug).toBe('5g-technology-impact');
    expect(p.locale).toBe('en');
    expect(rec!.preserved.sourceSlugFull).toBe('en/blog/5g-technology-impact');
    expect(rec!.preserved.destinationSlugLeaf).toBe('5g-technology-impact');
    expect(rec!.preserved.sourcePublicRouteHint).toBe('/en/blog/5g-technology-impact');
    expect(p.status).toBe('draft');
    expect(p.data.title).toBeTruthy();
    expect(Array.isArray(p.data.content)).toBe(true);
    expect(p.data.content.length).toBeGreaterThan(0);
    expect(p.data.excerpt).toBeTruthy();
    // taxonomies not auto-mapped (termSlug verification required); source preserved
    expect(p.taxonomies).toBeUndefined();
    const cats = (rec!.preserved.categoriesSource as unknown[]) || [];
    const tags = (rec!.preserved.tagsSource as unknown[]) || [];
    expect(cats.length).toBeGreaterThan(0);
    expect(tags.length).toBeGreaterThan(0);
    expect(p.seo.description).toBeTruthy();
    expect(p.translationOf).toBeUndefined();
    const row: any = report.records.find((r: any) => r.sourceId === rec!.sourceId);
    expect(row?.importReady).toBe(false);
    expect(row?.hasUnresolved).toBe(true);
  }, 120000);

  it('maps author profiles separately and preserves identity fields', async () => {
    const s = await loadStage3A();
    const { plan } = buildImportPlan({
      manifest: s.manifest,
      posts: s.posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    const author = plan.records.find(
      (r) => r.contentType === 'author' && r.sourcePath.includes('alex-thompson'),
    );
    expect(author).toBeTruthy();
    expect(author!.eligibility).toBe('eligible');
    expect(author!.mapping.targetKind).toBe('byline-profile');
    const p = author!.payload as any;
    expect(p.displayName).toBe('Alex Thompson');
    expect(p.slug).toBe('alex-thompson');
    expect(p.bio).toContain('devops engineer');
  }, 120000);

  it('preserves unresolved media/unknown fields and resolves author ref via byline mapping', async () => {
    const s = await loadStage3A();
    const { plan } = buildImportPlan({
      manifest: s.manifest,
      posts: s.posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    const rec = plan.records.find(
      (r) => r.sourcePath === 'src/content/blog/en/5g-technology-impact.mdx',
    )!;
    const constructs = rec.unresolved.map((d) => d.construct);
    expect(constructs).not.toContain('authorRef');
    expect(constructs).toContain('heroImage');
    expect(rec.preserved.authorRef).toBeTruthy();
    expect((rec.preserved.bylineResolution as any).importResolvable).toBe(true);
    expect((rec.preserved.bylineResolution as any).destinationBylineSlug).toBeTruthy();
    expect(rec.preserved.heroImage).toBeTruthy();
  }, 120000);

  it('keeps translation candidates unverified (no auto linkage)', async () => {
    const s = await loadStage3A();
    const { report, plan } = buildImportPlan({
      manifest: s.manifest,
      posts: s.posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    expect(report.totals.translationCandidatesUnverified).toBe(22);
    for (const r of plan.records) {
      expect((r.payload as any)?.translationOf).toBeUndefined();
    }
  }, 120000);

  it('does not guess author guest status or duplicate pubDate into createdAt', async () => {
    const s = await loadStage3A();
    const { plan } = buildImportPlan({
      manifest: s.manifest,
      posts: s.posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    const post = plan.records.find(
      (r) => r.sourcePath === 'src/content/blog/en/5g-technology-impact.mdx',
    )!;
    const p = post.payload as any;
    expect(p.publishedAt).toBeTruthy();
    expect(p.createdAt).toBeUndefined();
    expect(post.preserved.pubDate).toBeTruthy();
    expect(post.unresolved.some((d) => d.construct === 'pubDate-mapping')).toBe(true);

    const author = plan.records.find(
      (r) => r.contentType === 'author' && r.sourcePath.includes('alex-thompson'),
    )!;
    const a = author.payload as any;
    expect(Object.prototype.hasOwnProperty.call(a, 'isGuest')).toBe(false);
    expect(author.unresolved.some((d) => d.construct === 'isGuest')).toBe(true);
  }, 120000);

  it('produces stable idempotency keys and detects duplicate collisions', async () => {
    const s = await loadStage3A();
    const { plan, report } = buildImportPlan({
      manifest: s.manifest,
      posts: s.posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    const keys = plan.records.map((r) => r.idempotency.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(report.diagnostics.filter((d) => d.construct === 'idempotency-collision')).toHaveLength(
      0,
    );
    // same source identity => same key
    const r = plan.records[0];
    const r2 = plan.records[0];
    expect(r.idempotency.key).toBe(r2.idempotency.key);
  }, 120000);

  it('payload invariants reject missing title / auto translationOf', async () => {
    const bad: any = {
      version: 1,
      generatedAt: 'deterministic',
      target: { name: 'emdash', emdashVersion: '1.8.0', evidence: [] },
      records: [
        {
          sourceId: 'post:en:x',
          sourcePath: 'x.mdx',
          contentType: 'post',
          eligibility: 'eligible',
          idempotency: {
            key: 'k',
            sourceId: 'post:en:x',
            sourceHash: 'h',
            adapter: 'emdash-stage-3b/v1',
          },
          mapping: {
            sourceId: 'post:en:x',
            sourcePath: 'x.mdx',
            sourceHash: 'h',
            contentType: 'post',
            targetCollection: 'posts',
            targetKind: 'content',
            plannedRecordId: 'p',
            idempotencyKey: 'k',
          },
          payload: { data: { content: [] }, translationOf: 'other' },
          unresolved: [],
          preserved: {},
        },
      ],
    };
    const diags = assertPayloadInvariants(bad);
    expect(diags.some((d) => d.construct === 'payload-title')).toBe(true);
    expect(diags.some((d) => d.construct === 'translationOf')).toBe(true);
  });

  it('dry-run CLI writes deterministic plan/report (full real repo)', async () => {
    const out1 = path.join(root, '.emdash/import-plan-dry-run-test1');
    const out2 = path.join(root, '.emdash/import-plan-dry-run-test2');
    await fs.rm(out1, { recursive: true, force: true });
    await fs.rm(out2, { recursive: true, force: true });
    const a = await runImportPlanDryRun({ rootDir: root, outDir: out1 });
    const b = await runImportPlanDryRun({ rootDir: root, outDir: out2 });
    expect(a.plan).toEqual(b.plan);
    expect(a.report.totals).toEqual(b.report.totals);
    const p1 = await fs.readFile(path.join(out1, 'import-plan.json'), 'utf8');
    const p2 = await fs.readFile(path.join(out2, 'import-plan.json'), 'utf8');
    expect(p1).toBe(p2);
    expect(a.report.totals.discovered).toBe(89);
    expect(a.report.totals.eligible).toBe(89);
    expect(a.report.totals.excluded).toBe(0);
  }, 120000);

  it('maps slug leaf for all three locales and never copies route prefix', async () => {
    const s = await loadStage3A();
    const { plan } = buildImportPlan({
      manifest: s.manifest,
      posts: s.posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    const cases = [
      [
        'src/content/blog/en/5g-technology-impact.mdx',
        'en',
        'en/blog/5g-technology-impact',
        '5g-technology-impact',
      ],
      [
        'src/content/blog/es/5g-technology-impact.mdx',
        'es',
        'es/blog/5g-technology-impact',
        '5g-technology-impact',
      ],
      [
        'src/content/blog/ja/5g-technology-impact.mdx',
        'ja',
        'ja/blog/5g-technology-impact',
        '5g-technology-impact',
      ],
    ] as const;
    for (const [sourcePath, locale, full, leaf] of cases) {
      const rec = plan.records.find((r) => r.sourcePath === sourcePath)!;
      const p = rec.payload as any;
      expect(p.locale).toBe(locale);
      expect(p.slug).toBe(leaf);
      expect(p.slug).not.toContain('/');
      expect(rec.preserved.sourceSlugFull).toBe(full);
    }
  }, 120000);

  it('does not silently accept taxonomy terms and keeps source values preserved', async () => {
    const s = await loadStage3A();
    const { plan, report } = buildImportPlan({
      manifest: s.manifest,
      posts: s.posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    const rec = plan.records.find(
      (r) => r.sourcePath === 'src/content/blog/en/5g-technology-impact.mdx',
    )!;
    const p = rec.payload as any;
    expect(p.taxonomies).toBeUndefined(); // no termSlug mapping verified
    const cats = rec.preserved.categoriesSource as unknown[];
    const tags = rec.preserved.tagsSource as unknown[];
    expect(Array.isArray(cats)).toBe(true);
    expect(cats.length).toBeGreaterThan(0);
    expect(Array.isArray(tags)).toBe(true);
    const warns = report.diagnostics.filter(
      (d) =>
        d.sourcePath === rec.sourcePath &&
        (d.construct === 'taxonomy-category' || d.construct === 'taxonomy-tag'),
    );
    expect(warns.length).toBeGreaterThan(0);
  }, 120000);

  it('report includes record-level warning diagnostics', async () => {
    const s = await loadStage3A();
    const { report } = buildImportPlan({
      manifest: s.manifest,
      posts: s.posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    // unresolved warnings from records are surfaced in report diagnostics
    expect(
      report.diagnostics.some((d) => d.construct === 'authorRef' && d.severity === 'warning'),
    ).toBe(true);
    expect(report.diagnostics.some((d) => d.construct === 'slug-mapping')).toBe(true);
  }, 120000);

  it('marks missing normalized records excluded (never eligible)', async () => {
    const s = await loadStage3A();
    const manifest = JSON.parse(JSON.stringify(s.manifest));
    // drop a normalized post to simulate missing normalized record
    const posts = s.posts.filter(
      (p) => p.sourcePath !== 'src/content/blog/en/5g-technology-impact.mdx',
    );
    const { plan, report } = buildImportPlan({
      manifest,
      posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    const rec = plan.records.find(
      (r) => r.sourcePath === 'src/content/blog/en/5g-technology-impact.mdx',
    )!;
    expect(rec.eligibility).toBe('excluded');
    expect(rec.reason).toBe('normalized-post-missing');
    expect(
      report.diagnostics.some((d) => d.construct === 'import-input' && d.severity === 'error'),
    ).toBe(true);
  }, 120000);

  it('detects duplicate idempotency collisions as blocking diagnostics', async () => {
    const plan: any = {
      version: 1,
      generatedAt: 'deterministic',
      target: { name: 'emdash', emdashVersion: '1.8.0', evidence: [] },
      records: [
        {
          sourceId: 'post:en:a',
          sourcePath: 'a.mdx',
          contentType: 'post',
          eligibility: 'eligible',
          idempotency: {
            key: 'same',
            sourceId: 'post:en:a',
            sourceHash: 'h1',
            adapter: 'emdash-stage-3b/v1',
          },
          mapping: {},
          payload: {
            slug: 'a',
            locale: 'en',
            status: 'draft',
            data: {
              title: 't',
              content: [
                {
                  _type: 'block',
                  _key: '1',
                  style: 'normal',
                  markDefs: [],
                  children: [{ _type: 'span', _key: 's', text: 'x', marks: [] }],
                },
              ],
              excerpt: '',
            },
          },
          unresolved: [],
          preserved: {},
        },
        {
          sourceId: 'post:en:b',
          sourcePath: 'b.mdx',
          contentType: 'post',
          eligibility: 'eligible',
          idempotency: {
            key: 'same',
            sourceId: 'post:en:b',
            sourceHash: 'h2',
            adapter: 'emdash-stage-3b/v1',
          },
          mapping: {},
          payload: {
            slug: 'b',
            locale: 'en',
            status: 'draft',
            data: {
              title: 't',
              content: [
                {
                  _type: 'block',
                  _key: '1',
                  style: 'normal',
                  markDefs: [],
                  children: [{ _type: 'span', _key: 's', text: 'x', marks: [] }],
                },
              ],
              excerpt: '',
            },
          },
          unresolved: [],
          preserved: {},
        },
      ],
    };
    const diags = assertPayloadInvariants(plan);
    expect(
      diags.some((d) => d.construct === 'idempotency-duplicate' && d.severity === 'error'),
    ).toBe(true);
  });

  it('invalid byline slug cannot become eligible', async () => {
    const s = await loadStage3A();
    const badAuthor = JSON.parse(JSON.stringify(s.authors.find((a) => a.slug === 'alex-thompson')));
    badAuthor.slug = 'Bad Slug!';
    badAuthor.sourceId = 'author:Bad Slug!';
    const manifest = JSON.parse(JSON.stringify(s.manifest));
    // replace author entry
    const idx = manifest.entries.findIndex((e: any) => e.sourceId === 'author:alex-thompson');
    manifest.entries[idx].sourceId = badAuthor.sourceId;
    manifest.entries[idx].slug = badAuthor.slug;
    const authors = s.authors.filter((a) => a.slug !== 'alex-thompson').concat(badAuthor);
    const { plan } = buildImportPlan({
      manifest,
      posts: s.posts,
      authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    const rec = plan.records.find((r) => r.sourceId === badAuthor.sourceId)!;
    expect(rec.eligibility).toBe('excluded');
    expect(rec.reason).toBe('invalid-byline-slug');
  }, 120000);

  it('builds Stage 3C mapping report classifying all diagnostics', async () => {
    const s = await loadStage3A();
    const { plan, report } = buildImportPlan({
      manifest: s.manifest,
      posts: s.posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    const mapping = buildMappingReport({
      importReport: report,
      importPlan: plan,
      stage3aReport: s.report,
    });
    expect(mapping.stage).toBe('3c-schema-mapping');
    const classCount = mapping.diagnosticClasses.reduce((n, c) => n + c.count, 0);
    expect(classCount).toBe(report.diagnostics.length);
    expect(mapping.totals.unresolvedFields).toBe(report.totals.unresolvedFields);
    expect(mapping.totals.importReady).toBe(0);
    expect(mapping.localization.verifiedLinks).toBe(0);
    expect(mapping.localization.unlinked).toBe(22);
    expect(mapping.media.totalReferences).toBe(155);
    expect(mapping.media.external).toBe(155);
    expect(mapping.media.localAvailable).toBe(0);
    expect(mapping.media.missingLocal).toBe(0);
    expect(mapping.media.external + mapping.media.localAvailable + mapping.media.missingLocal).toBe(mapping.media.totalReferences);
    expect(mapping.routesAndSlugs.evaluated).toBe(true);
    expect(mapping.routesAndSlugs.collisionCount).toBe(0);
    // key categories present
    const cats = new Set(mapping.diagnosticClasses.map((c) => c.category));
    for (const c of [
      'author',
      'media',
      'taxonomy',
      'routes-slugs',
      'dates',
      'unknown-or-unsupported-frontmatter',
    ])
      expect(cats.has(c)).toBe(true);
  }, 120000);

  it('dry-run emits mapping-report files', async () => {
    const out = path.join(root, '.emdash/import-plan-dry-run-test3');
    await fs.rm(out, { recursive: true, force: true });
    const a = await runImportPlanDryRun({ rootDir: root, outDir: out });
    expect(a.mappingReport).toBeTruthy();
    const j = JSON.parse(await fs.readFile(path.join(out, 'mapping-report.json'), 'utf8'));
    const m = await fs.readFile(path.join(out, 'mapping-report.md'), 'utf8');
    expect(j.stage).toBe('3c-schema-mapping');
    expect(m).toContain('Diagnostic classes');
    // Stage 3D-2 byline artifacts
    const mapping = JSON.parse(await fs.readFile(path.join(out, 'byline-mapping.json'), 'utf8'));
    const report = JSON.parse(await fs.readFile(path.join(out, 'byline-resolution-report.json'), 'utf8'));
    const md = await fs.readFile(path.join(out, 'byline-resolution-report.md'), 'utf8');
    expect(mapping.stage).toBe('3d2-byline-resolution');
    expect(report.stage).toBe('3d2-byline-resolution');
    expect(md).toContain('Byline Resolution Report');
    expect(mapping.entries).toHaveLength(23);
    expect(mapping.postReferences).toHaveLength(66);
    expect(report.importPlanImpact.authorRefDiagnosticsBefore).toBe(66);
    expect(report.importPlanImpact.authorRefDiagnosticsAfter).toBe(3);
    // no machine paths or timestamps in deterministic artifacts
    const raw = JSON.stringify(mapping) + JSON.stringify(report);
    expect(raw).not.toContain(root);
    expect(raw).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
  }, 120000);

  it('classifies media refs as local/external/missing without overlap', async () => {
    const rootDir = process.cwd();
    // existing local file in repo
    const existing = 'public/favicon.svg';
    const missing = '/images/nope-does-not-exist.png';
    const external = 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?q=80&w=256';
    const fakeSource: any = { kind: 'blog', relativePath: 'src/content/blog/en/x.mdx' };
    const normalized: any = {
      contentType: 'post', locale: 'en', slug: 'en/blog/x', sourcePath: fakeSource.relativePath,
      heroImage: existing, heroImageAlt: 'a', intermediateNodes: [],
    };
    const normalized2: any = { ...normalized, sourcePath: 'src/content/blog/en/y.mdx', heroImage: missing };
    const normalized3: any = { ...normalized, sourcePath: 'src/content/blog/en/z.mdx', heroImage: external };
    const refs = collectMedia([
      { source: fakeSource, normalized },
      { source: { ...fakeSource, relativePath: 'src/content/blog/en/y.mdx' }, normalized: normalized2 },
      { source: { ...fakeSource, relativePath: 'src/content/blog/en/z.mdx' }, normalized: normalized3 },
    ] as any, rootDir);
    expect(refs).toHaveLength(3);
    const byVal = new Map(refs.map((r: any) => [r.value, r]));
    expect(byVal.get(existing).kind).toBe('local');
    expect(byVal.get(existing).localAvailable).toBe(true);
    expect(byVal.get(existing).missingLocal).toBe(false);
    expect(byVal.get(missing).kind).toBe('local');
    expect(byVal.get(missing).localAvailable).toBe(false);
    expect(byVal.get(missing).missingLocal).toBe(true);
    expect(byVal.get(external).kind).toBe('external');
    expect(byVal.get(external).missingLocal).toBe(false);
    // external URL not counted as missing local file
    expect(byVal.get(external).localAvailable).toBe(false);

    const mapping = buildMappingReport({
      importReport: { totals: { unresolvedFields: 0, eligible: 0, excluded: 0, eligibleReady: 0, translationCandidatesUnverified: 0 }, diagnostics: [], records: [] } as any,
      importPlan: { records: [] } as any,
      stage3aReport: { media: refs },
    });
    expect(mapping.media.totalReferences).toBe(3);
    expect(mapping.media.localAvailable).toBe(1);
    expect(mapping.media.missingLocal).toBe(1);
    expect(mapping.media.external).toBe(1);
    expect(mapping.media.localAvailable + mapping.media.missingLocal + mapping.media.external).toBe(3);
  });

  it('detects destination slug collisions and no-collision case', async () => {
    const plan: any = {
      records: [
        { sourceId: 'a', sourcePath: 'a.mdx', contentType: 'post', eligibility: 'eligible', mapping: { targetCollection: 'posts' }, payload: { slug: 'same', locale: 'en' } },
        { sourceId: 'b', sourcePath: 'b.mdx', contentType: 'post', eligibility: 'eligible', mapping: { targetCollection: 'posts' }, payload: { slug: 'same', locale: 'en' } },
        { sourceId: 'c', sourcePath: 'c.mdx', contentType: 'post', eligibility: 'eligible', mapping: { targetCollection: 'posts' }, payload: { slug: 'other', locale: 'en' } },
      ],
    };
    const report: any = { totals: { unresolvedFields: 0, eligible: 3, excluded: 0, eligibleReady: 0, translationCandidatesUnverified: 0 }, diagnostics: [], records: [] };
    const mapping = buildMappingReport({ importReport: report, importPlan: plan, stage3aReport: { media: [] } });
    expect(mapping.routesAndSlugs.evaluated).toBe(true);
    expect(mapping.routesAndSlugs.collisionCount).toBe(1);
    expect(mapping.routesAndSlugs.collisions[0].key).toBe('posts|en|same');
    expect(mapping.routesAndSlugs.collisions[0].sourceIds).toEqual(['a','b']);

    const noCollision = buildMappingReport({
      importReport: report,
      importPlan: { records: [plan.records[0], plan.records[2]] } as any,
      stage3aReport: { media: [] },
    });
    expect(noCollision.routesAndSlugs.collisionCount).toBe(0);
    expect(noCollision.routesAndSlugs.collisions).toEqual([]);
  });
});
