import { describe, expect, it } from 'vitest';
import path from 'node:path';
import fs from 'node:fs/promises';
import { discoverSources } from './discover.js';
import { parseFrontmatter } from './frontmatter.js';
import { normalizeDocument } from './normalize.js';
import { convertBodyToPortableText } from './portable-text.js';
import { buildManifest, buildReport, buildTranslationCandidates, collectMedia } from './analyze.js';
import { runMigrationDryRun } from './run.js';

const root = process.cwd();
const fx = path.join(root, 'src/migration/__fixtures__');

describe('migration engine', () => {
  it('discovers markdown/mdx and parses frontmatter', async () => {
    const { documents, diagnostics } = await discoverSources({
      rootDir: fx,
      blogDir: path.join(fx, 'blog'),
      authorsDir: path.join(fx, 'authors'),
    });
    expect(documents.length).toBe(5);
    expect(diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
    const post = documents.find((d) => d.relativePath.endsWith('/en/valid-post.mdx'))!;
    expect(post.locale).toBe('en');
    expect(post.slug).toBe('en/blog/valid-post');
    expect(post.frontmatter.title).toBe('Valid Post');
  });

  it('validates frontmatter and reports missing required fields', async () => {
    const { documents } = await discoverSources({
      rootDir: fx,
      blogDir: path.join(fx, 'blog'),
      authorsDir: path.join(fx, 'authors'),
    });
    const invalid = documents.find((d) => d.relativePath.includes('invalid-post'))!;
    const res = normalizeDocument(invalid);
    expect(res.blocked).toBe(true);
    expect(res.diagnostics.some((d) => d.construct === 'title' && d.severity === 'error')).toBe(
      true,
    );
  });

  it('converts markdown AST to portable text (headings/lists/links/marks/code/blockquote)', async () => {
    const { documents } = await discoverSources({
      rootDir: fx,
      blogDir: path.join(fx, 'blog'),
      authorsDir: path.join(fx, 'authors'),
    });
    const doc = documents.find((d) => d.relativePath.endsWith('/en/valid-post.mdx'))!;
    const res = normalizeDocument(doc);
    expect(res.diagnostics.filter((d: any) => d.severity === 'error')).toEqual([]);
    expect(res.blocked).toBe(false);
    const body = (res.document as any).body;
    expect(body.some((n: any) => n.style === 'h1')).toBe(true);
    expect(body.some((n: any) => n.listItem === 'bullet')).toBe(true);
    expect(body.some((n: any) => n.listItem === 'number')).toBe(true);
    expect(
      body.some(
        (n: any) =>
          n._type === 'codeBlock' && n.language === 'js' && n.code.includes('console.log'),
      ),
    ).toBe(true);
    const para = body.find(
      (n: any) =>
        n.style === 'normal' && n.children?.some((c: any) => String(c.text).includes('bold')),
    );
    const marks = para.children.flatMap((c: any) => c.marks || []);
    expect(marks).toContain('strong');
    expect(marks).toContain('em');
    expect(marks).toContain('code');
    expect(
      para.markDefs.some((m: any) => m._type === 'link' && m.href === 'https://example.com'),
    ).toBe(true);
    expect(body.some((n: any) => n.style === 'blockquote')).toBe(true);
  });

  it('detects unsupported MDX/JSX/import constructs as blocking diagnostics', async () => {
    const { documents } = await discoverSources({
      rootDir: fx,
      blogDir: path.join(fx, 'blog'),
      authorsDir: path.join(fx, 'authors'),
    });
    const doc = documents.find((d) => d.relativePath.includes('unsupported.mdx'))!;
    const res = normalizeDocument(doc);
    expect(res.blocked).toBe(true);
    expect(res.diagnostics.some((d) => d.construct.includes('mdx') && d.severity === 'error')).toBe(
      true,
    );
  });

  it('preserves unicode/Japanese text', async () => {
    const { documents } = await discoverSources({
      rootDir: fx,
      blogDir: path.join(fx, 'blog'),
      authorsDir: path.join(fx, 'authors'),
    });
    const doc = documents.find((d) => d.relativePath.endsWith('valid-ja.mdx'))!;
    const res = normalizeDocument(doc);
    expect((res.document as any).title).toContain('日本語タイトル');
    const body = (res.document as any).body;
    const text = JSON.stringify(body);
    expect(text).toContain('これは日本語の本文です。');
  });

  it('builds translation candidates (no auto verification) and media inventory', async () => {
    const { documents } = await discoverSources({
      rootDir: fx,
      blogDir: path.join(fx, 'blog'),
      authorsDir: path.join(fx, 'authors'),
    });
    const normalized = documents.map((source) => {
      const r = normalizeDocument(source);
      return { source, normalized: r.document, diagnostics: r.diagnostics, blocked: r.blocked };
    });
    const posts = normalized.map((n) => n.normalized).filter((n: any) => n?.contentType === 'post');
    const candidates = buildTranslationCandidates(posts as any);
    const validPost = candidates.find((c) => c.key === 'valid-post')!;
    expect(validPost).toBeTruthy();
    expect(validPost.verified).toBe(false);
    expect(validPost.locales.en.slug).toBe('en/blog/valid-post');
    expect(validPost.locales.ja.slug).toBe('ja/blog/valid-post');
    expect(validPost.missingLocales).toEqual(['es']);
    const media = collectMedia(normalized as any, fx);
    expect(media.some((m) => m.field === 'heroImage' && m.value.includes('hero.jpg'))).toBe(true);
  });

  it('generates deterministic manifest and is idempotent across runs', async () => {
    const out1 = path.join(root, '.emdash/test-run-1');
    const out2 = path.join(root, '.emdash/test-run-2');
    await fs.rm(out1, { recursive: true, force: true });
    await fs.rm(out2, { recursive: true, force: true });
    const a = await runMigrationDryRun({
      rootDir: fx,
      outDir: out1,
      blogDir: path.join(fx, 'blog'),
      authorsDir: path.join(fx, 'authors'),
    });
    const b = await runMigrationDryRun({
      rootDir: fx,
      outDir: out2,
      blogDir: path.join(fx, 'blog'),
      authorsDir: path.join(fx, 'authors'),
    });
    expect(a.manifest).toEqual(b.manifest);
    expect(a.report.totals).toEqual(b.report.totals);
    const m1 = await fs.readFile(path.join(out1, 'migration-manifest.json'), 'utf8');
    const m2 = await fs.readFile(path.join(out2, 'migration-manifest.json'), 'utf8');
    expect(m1).toBe(m2);
  });

  it('returns non-zero exit code for blocking errors', async () => {
    const out = path.join(root, '.emdash/test-run-blocking');
    await fs.rm(out, { recursive: true, force: true });
    const r = await runMigrationDryRun({
      rootDir: fx,
      outDir: out,
      blogDir: path.join(fx, 'blog'),
      authorsDir: path.join(fx, 'authors'),
    });
    expect(r.exitCode).toBe(1);
    expect(r.report.totals.blocked).toBeGreaterThan(0);
  });

  it(
    'scans actual repository inventory and produces deterministic report',
    { timeout: 120000 },
    async () => {
      const out = path.join(root, '.emdash/migration-dry-run');
      const r = await runMigrationDryRun({ rootDir: root, outDir: out });
      // real inventory (from source of truth)
      expect(r.report.totals.discovered).toBe(89); // 66 blog + 23 authors
      expect(r.report.totals.byLocale.en).toBe(22);
      expect(r.report.totals.byLocale.es).toBe(22);
      expect(r.report.totals.byLocale.ja).toBe(22);
      expect(r.report.totals.byLocale.unknown).toBe(23); // authors
      expect(r.report.totals.duplicateIdentifiers).toBe(0);
      expect(r.report.totals.converted).toBeGreaterThan(0);
      // no silent drop: manifest entries == discovered
      expect(r.manifest.entries.length).toBe(r.report.totals.discovered);
      // stable ids
      const ids = new Set(r.manifest.entries.map((e) => e.sourceId));
      expect(ids.size).toBe(r.manifest.entries.length);
      // deterministic rerun
      const r2 = await runMigrationDryRun({ rootDir: root, outDir: out });
      expect(r2.manifest).toEqual(r.manifest);
      // report files written
      await expect(fs.stat(path.join(out, 'migration-manifest.json'))).resolves.toBeTruthy();
      // exit code depends on content; assert report exists and is consistent
      expect([0, 1]).toContain(r.exitCode);
    },
  );
});
