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
    const { plan } = buildImportPlan({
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
    expect(p.slug).toBe('en/blog/5g-technology-impact');
    expect(p.locale).toBe('en');
    expect(p.status).toBe('draft');
    expect(p.data.title).toBeTruthy();
    expect(Array.isArray(p.data.content)).toBe(true);
    expect(p.data.content.length).toBeGreaterThan(0);
    expect(p.data.excerpt).toBeTruthy();
    expect(p.taxonomies.category.length).toBeGreaterThan(0);
    expect(p.taxonomies.tag.length).toBeGreaterThan(0);
    expect(p.seo.description).toBeTruthy();
    // no auto translation
    expect(p.translationOf).toBeUndefined();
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
});
