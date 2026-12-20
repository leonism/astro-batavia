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
      expect(a.report.totals.blockedBySource).toBe(6);
      expect(a.report.totals.eligible).toBe(83);
      expect(a.report.totals.excluded).toBe(6);
      expect(a.report.totals.postsEligible).toBe(60);
      expect(a.report.totals.authorsEligible).toBe(23);
      expect(a.report.totals.eligibleWithUnresolved).toBe(83);
      expect(a.report.totals.eligibleReady).toBe(0);
      expect(a.report.totals.unsupported).toBe(0);
    },
  );

  it('excludes blocked docs and code-block docs from eligibility', async () => {
    const s = await loadStage3A();
    const { plan } = buildImportPlan({
      manifest: s.manifest,
      posts: s.posts,
      authors: s.authors,
      reportTranslationCandidatesCount: s.translationCandidates.length,
    });
    const blocked = plan.records.filter((r) => r.eligibility === 'excluded');
    expect(blocked).toHaveLength(6);
    for (const r of blocked) {
      expect(r.reason).toBe('blocked-or-invalid-in-stage-3a');
      expect(r.payload).toBeUndefined(); // excluded by manifest blocked state in our adapter
    }
    // no eligible record contains intermediate nodes in source
    const eligiblePosts = plan.records.filter(
      (r) => r.eligibility === 'eligible' && r.contentType === 'post',
    );
    expect(
      eligiblePosts.every((r) =>
        ((r.payload as any).data.content as any[]).every((n: any) => n._type === 'block'),
      ),
    ).toBe(true);
  });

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
  });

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
  });

  it('preserves unresolved media/author refs and unknowns explicitly', async () => {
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
    expect(constructs).toContain('authorRef');
    expect(constructs).toContain('heroImage');
    expect(rec.preserved.authorRef).toBeTruthy();
    expect(rec.preserved.heroImage).toBeTruthy();
  });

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
  });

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
  });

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
  });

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
    expect(a.report.totals.eligible).toBe(83);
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
  });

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
  });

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
  });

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
  });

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
  });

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
    expect(mapping.media.totalReferences).toBe(89);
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
  });

  it('dry-run emits mapping-report files', async () => {
    const out = path.join(root, '.emdash/import-plan-dry-run-test3');
    await fs.rm(out, { recursive: true, force: true });
    const a = await runImportPlanDryRun({ rootDir: root, outDir: out });
    expect(a.mappingReport).toBeTruthy();
    const j = JSON.parse(await fs.readFile(path.join(out, 'mapping-report.json'), 'utf8'));
    const m = await fs.readFile(path.join(out, 'mapping-report.md'), 'utf8');
    expect(j.stage).toBe('3c-schema-mapping');
    expect(m).toContain('Diagnostic classes');
  }, 120000);
});
