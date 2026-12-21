import { describe, expect, it } from 'vitest';
import path from 'node:path';
import fs from 'node:fs/promises';
import { discoverSources } from './discover.js';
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

  it('converts markdown AST to verified PT and converts fenced code to EmDash code block', async () => {
    const { documents } = await discoverSources({
      rootDir: fx,
      blogDir: path.join(fx, 'blog'),
      authorsDir: path.join(fx, 'authors'),
    });
    const doc = documents.find((d) => d.relativePath.endsWith('/en/valid-post.mdx'))!;
    const res = normalizeDocument(doc);
    expect(res.diagnostics.some((d: any) => d.construct === 'unverified-pt-code-block')).toBe(
      false,
    );
    expect(res.blocked).toBe(false);
    const post = res.document as any;
    expect(post.intermediateNodes.some((n: any) => n._type === 'intermediate.codeBlock')).toBe(
      false,
    );
    const body = post.verifiedPortableText;
    expect(body.some((n: any) => n.style === 'h1')).toBe(true);
    expect(body.some((n: any) => n.listItem === 'bullet')).toBe(true);
    expect(body.some((n: any) => n.listItem === 'number')).toBe(true);
    const code = body.find((n: any) => n._type === 'code');
    expect(code).toBeTruthy();
    expect(code.language).toBe('js');
    expect(code.code).toContain('console.log("hi")');
    expect(code._key).toBeTruthy();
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

  it('preserves authorImage/authorURL/comment/readingTime and unknown frontmatter', async () => {
    const raw = `---\ntitle: T\nslug: en/blog/t\nlang: en\ncategories: [Blog]\ndescription: D\nauthor: Alex Thompson\nauthorImage: https://img.example/a.jpg\nauthorURL: https://example.com/a\npubDate: 2024-01-01T00:00:00.000Z\ntags: [a]\ndraft: false\ncomment: false\nreadingTime: 5 min\ncustomThing: keep-me\n---\n\nBody`;
    const fm = (await import('./frontmatter.js')).parseFrontmatter(raw, 'x.mdx');
    const res = normalizeDocument({
      kind: 'blog',
      sourcePath: '/tmp/x.mdx',
      relativePath: 'x.mdx',
      sourceHash: 'h',
      locale: 'en',
      slug: 'en/blog/t',
      extension: '.mdx',
      raw,
      frontmatter: fm.data,
      body: fm.body,
    } as any);
    const doc = res.document as any;
    expect(doc.authorImage).toBe('https://img.example/a.jpg');
    expect(doc.authorURL).toBe('https://example.com/a');
    expect(doc.comment).toBe(false);
    expect(doc.readingTime).toBe('5 min');
    expect(doc.unknownFrontmatter.customThing).toBe('keep-me');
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

  it('detects task lists, footnotes, math, and reference-style definitions as blocking/explicit diagnostics', () => {
    const task = convertBodyToPortableText('- [x] done\n- [ ] todo', {
      sourcePath: 't.md',
      extension: '.md',
    });
    expect(
      task.diagnostics.some((d) => d.construct === 'gfm-task-list' && d.severity === 'error'),
    ).toBe(true);
    const foot = convertBodyToPortableText('Hello[^1]\n\n[^1]: note', {
      sourcePath: 'f.md',
      extension: '.md',
    });
    expect(
      foot.diagnostics.some((d) => d.construct.includes('footnote') && d.severity === 'error'),
    ).toBe(true);
    const math = convertBodyToPortableText('$$x+1$$', { sourcePath: 'm.md', extension: '.md' });
    expect(
      math.diagnostics.some((d) => d.construct.includes('math') && d.severity === 'error'),
    ).toBe(true);
    const ref = convertBodyToPortableText('[link][id]\n\n[id]: https://example.com', {
      sourcePath: 'r.md',
      extension: '.md',
    });
    expect(
      ref.diagnostics.some((d) => d.construct === 'reference-link' && d.severity === 'error'),
    ).toBe(true);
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
    const body = (res.document as any).verifiedPortableText;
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

  it('keeps unverified image as intermediate node with blocking diagnostic', () => {
    const res = convertBodyToPortableText('![Alt text](./img/pic.png)', {
      sourcePath: 'x.mdx',
      extension: '.mdx',
      slug: 's',
      locale: 'en',
    });
    expect(res.blocked).toBe(true);
    expect(
      res.diagnostics.some(
        (d) => d.construct === 'unverified-pt-image-reference' && d.severity === 'error',
      ),
    ).toBe(true);
    expect(res.intermediateNodes).toEqual([
      {
        _type: 'intermediate.imageReference',
        _key: res.intermediateNodes[0]._key,
        sourcePathOrUrl: './img/pic.png',
        alt: 'Alt text',
        originalConstruct: 'image',
        verifiedEmDashSchema: false,
      },
    ]);
    expect(res.verifiedPortableText).toEqual([]);
  });

  it('verified portable text output contains only verified node types', () => {
    const res = convertBodyToPortableText('# Hi\n\nPara\n\n- a\n\n1. b\n\n> q', {
      sourcePath: 'x.md',
      extension: '.md',
    });
    expect(res.blocked).toBe(false);
    expect(res.intermediateNodes).toHaveLength(0);
    expect(res.verifiedPortableText.length).toBeGreaterThan(0);
    expect(res.verifiedPortableText.every((n) => n._type === 'block')).toBe(true);
  });

  it('detects translation collisions, preserves conflicting records, marks inconsistent, never auto-verifies', () => {
    const posts: any[] = [
      {
        contentType: 'post',
        sourceId: 'post:en:en/blog/same',
        locale: 'en',
        slug: 'en/blog/same',
        title: 'A',
      },
      {
        contentType: 'post',
        sourceId: 'post:en:en/blog/same-copy',
        locale: 'en',
        slug: 'en/blog/same',
        title: 'B',
      },
      {
        contentType: 'post',
        sourceId: 'post:es:es/blog/same',
        locale: 'es',
        slug: 'es/blog/same',
        title: 'A es',
      },
    ];
    const cands = buildTranslationCandidates(posts);
    expect(cands).toHaveLength(1);
    const c = cands[0];
    expect(c.verified).toBe(false);
    expect(c.collisions).toHaveLength(1);
    expect(c.collisions[0].locale).toBe('en');
    const ids = [c.collisions[0].kept.sourceId, c.collisions[0].dropped.sourceId].sort();
    expect(ids).toEqual(['post:en:en/blog/same', 'post:en:en/blog/same-copy']);
    expect(c.locales.en.sourceId).toBeTruthy();
    expect(c.inconsistent.some((x) => x.startsWith('collision:en:'))).toBe(true);
  });

  it('builds valid translation candidates without false collisions', () => {
    const posts: any[] = [
      {
        contentType: 'post',
        sourceId: 'post:en:en/blog/hello',
        locale: 'en',
        slug: 'en/blog/hello',
        title: 'Hello',
      },
      {
        contentType: 'post',
        sourceId: 'post:es:es/blog/hello',
        locale: 'es',
        slug: 'es/blog/hello',
        title: 'Hola',
      },
      {
        contentType: 'post',
        sourceId: 'post:ja:ja/blog/hello',
        locale: 'ja',
        slug: 'ja/blog/hello',
        title: 'こんにちは',
      },
    ];
    const cands = buildTranslationCandidates(posts);
    expect(cands).toHaveLength(1);
    const c = cands[0];
    expect(c.key).toBe('hello');
    expect(c.collisions).toHaveLength(0);
    expect(c.inconsistent).toHaveLength(0);
    expect(c.missingLocales).toEqual([]);
    expect(c.verified).toBe(false);
  });

  it('reconciles diagnostic counts and blocked status with manifest entries', async () => {
    const out = path.join(root, '.emdash/test-tmp-reconcile');
    await fs.rm(out, { recursive: true, force: true });
    const res = await runMigrationDryRun({
      rootDir: fx,
      outDir: out,
      blogDir: path.join(fx, 'blog'),
      authorsDir: path.join(fx, 'authors'),
    });
    const manifestDiagCount = res.manifest.entries.reduce((n, e) => n + e.diagnostics.length, 0);
    const reportDiagCount = res.report.diagnostics.length;
    expect(reportDiagCount).toBe(manifestDiagCount);
    const blockedManifest = res.manifest.entries.filter(
      (e) => e.conversionStatus === 'blocked',
    ).length;
    expect(res.report.totals.blocked).toBe(blockedManifest);
    expect(res.report.totals.errors).toBe(
      res.report.totals.validationErrors + res.report.totals.conversionErrors,
    );
    expect(res.report.diagnostics.some((d) => d.construct === 'translation-collision')).toBe(false);
  });

  it(
    'generates deterministic manifest and is idempotent across runs',
    { timeout: 15000 },
    async () => {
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
    },
  );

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
    'scans actual repository inventory with explicit assertions (no silent pass)',
    { timeout: 120000 },
    async () => {
      const out = path.join(root, '.emdash/migration-dry-run');
      const r = await runMigrationDryRun({ rootDir: root, outDir: out });
      expect(r.report.totals.discovered).toBe(89);
      expect(r.report.totals.byLocale.en).toBe(22);
      expect(r.report.totals.byLocale.es).toBe(22);
      expect(r.report.totals.byLocale.ja).toBe(22);
      expect(r.report.totals.byLocale.unknown).toBe(23);
      expect(r.report.totals.duplicateIdentifiers).toBe(0);
      expect(r.report.totals.missingAuthorReferences).toBe(0);
      // Stage 3D-1: fenced code blocks verified against EmDash 1.8.0 code PT schema.
      // No unverified-pt-code-block diagnostics remain.
      expect(
        r.report.diagnostics.some((d: any) => d.construct === 'unverified-pt-code-block'),
      ).toBe(false);
      expect(r.report.totals.invalid).toBe(r.report.totals.blocked);
      expect(r.report.totals.converted).toBe(89 - r.report.totals.blocked);
      expect(r.manifest.entries.length).toBe(89);
      expect(new Set(r.manifest.entries.map((e) => e.sourceId)).size).toBe(89);
      // diagnostic accounting reconciles
      expect(r.report.totals.errors).toBe(
        r.report.diagnostics.filter((d: any) => d.severity === 'error').length,
      );
      expect(r.report.totals.warnings).toBe(
        r.report.diagnostics.filter((d: any) => d.severity === 'warning').length,
      );
      expect(r.report.totals.validationErrors + r.report.totals.conversionErrors).toBe(
        r.report.totals.errors,
      );
      // manifest status reconciles
      expect(r.manifest.entries.filter((e: any) => e.validationStatus === 'invalid').length).toBe(
        r.report.totals.invalid,
      );
      expect(r.manifest.entries.filter((e: any) => e.conversionStatus === 'blocked').length).toBe(
        r.report.totals.blocked,
      );
      // deterministic rerun
      const r2 = await runMigrationDryRun({ rootDir: root, outDir: out });
      expect(r2.manifest).toEqual(r.manifest);
      // exit code must reflect blocking state
      expect(r.exitCode).toBe(r.report.totals.blocked > 0 || r.report.totals.invalid > 0 ? 1 : 0);
    },
  );

  it('malformed MDX parse failure returns actionable diagnostic, empty verified nodes, preserved raw intermediate node, blocked=true', () => {
    const badMdx = 'import X from "./x"\n\n<Component>\n  {unclosed';
    const res = convertBodyToPortableText(badMdx, {
      sourcePath: 'bad.mdx',
      extension: '.mdx',
      locale: 'en',
      slug: 'en/blog/bad',
    });
    expect(res.blocked).toBe(true);
    expect(res.verifiedPortableText).toEqual([]);
    expect(res.intermediateNodes).toHaveLength(1);
    expect(res.intermediateNodes[0]._type).toBe('intermediate.rawBody');
    expect((res.intermediateNodes[0] as any).source).toContain('{unclosed');
    expect((res.intermediateNodes[0] as any).verifiedEmDashSchema).toBe(false);
    expect(
      res.diagnostics.some(
        (d) =>
          d.construct === 'markdown-parse' &&
          d.severity === 'error' &&
          d.reason.includes('AST parse failed'),
      ),
    ).toBe(true);
  });

  it('malformed Markdown with broken frontmatter is blocked with actionable diagnostic and no silent discard (runMigrationDryRun)', async () => {
    const tmp = path.join(root, '.emdash/test-tmp-malformed-md');
    await fs.rm(tmp, { recursive: true, force: true });
    await fs.mkdir(path.join(tmp, 'blog/en'), { recursive: true });
    await fs.mkdir(path.join(tmp, 'authors'), { recursive: true });
    // malformed YAML frontmatter
    await fs.writeFile(
      path.join(tmp, 'blog/en/bad.md'),
      `---\ntitle: "unterminated\nslug: en/blog/bad\n---\n\nBody`,
    );
    const out = path.join(tmp, 'out');
    const r = await runMigrationDryRun({
      rootDir: tmp,
      outDir: out,
      blogDir: path.join(tmp, 'blog'),
      authorsDir: path.join(tmp, 'authors'),
    });
    expect(r.report.totals.blocked).toBeGreaterThan(0);
    const entry = r.manifest.entries.find((e) => e.sourcePath.includes('bad.md'));
    expect(entry).toBeTruthy();
    expect(entry!.conversionStatus).toBe('blocked');
    expect(entry!.diagnostics.some((d) => d.severity === 'error' && d.reason.length > 0)).toBe(
      true,
    );
    expect(
      r.report.diagnostics.some((d) => d.sourcePath.includes('bad.md') && d.severity === 'error'),
    ).toBe(true);
  });

  it('end-to-end collision through runMigrationDryRun: blocks affected entry, preserves records, reconciles counts, deterministic', async () => {
    const tmp = path.join(root, '.emdash/test-tmp-collision');
    await fs.rm(tmp, { recursive: true, force: true });
    await fs.mkdir(path.join(tmp, 'blog/en'), { recursive: true });
    await fs.mkdir(path.join(tmp, 'authors'), { recursive: true });
    const base = (title: string, slug: string) =>
      `---\ntitle: ${title}\nslug: ${slug}\nlang: en\ncategories: [Blog]\ndescription: d\nauthor: Astro Batavia\nauthorImage: https://x.test/a.png\nauthorURL: https://x.test\npubDate: 2024-01-01T00:00:00.000Z\ntags: [a]\ndraft: false\ncomment: false\n---\n\nBody`;
    // same locale + same slug tail => same translation candidate key; different source files
    await fs.writeFile(path.join(tmp, 'blog/en/same.mdx'), base('A', 'en/blog/same'));
    await fs.writeFile(path.join(tmp, 'blog/en/same-copy.mdx'), base('B', 'en/blog/same'));
    const out1 = path.join(tmp, 'out1');
    const out2 = path.join(tmp, 'out2');
    const r1 = await runMigrationDryRun({
      rootDir: tmp,
      outDir: out1,
      blogDir: path.join(tmp, 'blog'),
      authorsDir: path.join(tmp, 'authors'),
    });
    const r2 = await runMigrationDryRun({
      rootDir: tmp,
      outDir: out2,
      blogDir: path.join(tmp, 'blog'),
      authorsDir: path.join(tmp, 'authors'),
    });

    expect(r1.report.translationCandidates).toHaveLength(1);
    const cand = r1.report.translationCandidates[0];
    expect(cand.verified).toBe(false);
    expect(cand.collisions).toHaveLength(1);
    expect(cand.collisions[0].locale).toBe('en');

    // conflicting records preserved with actual repo-relative paths (not sourceId)
    const paths = [
      cand.collisions[0].kept.sourcePath,
      cand.collisions[0].dropped.sourcePath,
    ].sort();
    expect(paths).toEqual(['blog/en/same-copy.mdx', 'blog/en/same.mdx']);
    expect(cand.collisions[0].kept.sourcePath).not.toContain('post:');
    expect(cand.collisions[0].dropped.sourcePath).not.toContain('post:');

    // collision diagnostic references actual repo file and blocked
    const collisionDiag = r1.report.diagnostics.find(
      (d) => d.construct === 'translation-collision',
    );
    expect(collisionDiag).toBeTruthy();
    expect(collisionDiag!.sourcePath).toBe(cand.collisions[0].dropped.sourcePath);
    const blockedEntry = r1.manifest.entries.find(
      (e) => e.sourcePath === collisionDiag!.sourcePath,
    );
    expect(blockedEntry).toBeTruthy();
    expect(blockedEntry!.conversionStatus).toBe('blocked');
    expect(blockedEntry!.diagnostics.some((d) => d.construct === 'translation-collision')).toBe(
      true,
    );

    // report includes it and counts reconcile
    const manifestDiagCount = r1.manifest.entries.reduce((n, e) => n + e.diagnostics.length, 0);
    expect(r1.report.diagnostics.length).toBe(manifestDiagCount);
    expect(r1.report.totals.errors).toBe(
      r1.report.totals.validationErrors + r1.report.totals.conversionErrors,
    );

    // deterministic
    expect(r1.manifest).toEqual(r2.manifest);
    expect(r1.report.totals).toEqual(r2.report.totals);
  });

  it('converts fenced code blocks to verified EmDash code PT (language/content preserved)', () => {
    const md = [
      '```js',
      'const x = 1;',
      'console.log(x < 2 && x > 0);',
      '```',
      '',
      '```typescript',
      'type A = { x: string };',
      '```',
      '',
      '```json',
      '{"a":[1,2],"b":"<>&"}',
      '```',
      '',
      '```html',
      '<div class="x">&amp;</div>',
      '```',
      '',
      '```css',
      '.x { color: red; }',
      '```',
      '',
      '```',
      'plain fence no lang',
      'line2',
      '```',
      '',
      '```unknownlang',
      'weird chars: `~!@#$%^&*()_+{}|:"<>?\\n\\t',
      '```',
      '',
      '```',
      '```',
    ].join('\n');
    const res = convertBodyToPortableText(md, { sourcePath: 'x.md', extension: '.md' });
    expect(res.blocked).toBe(false);
    expect(res.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(res.intermediateNodes.length).toBe(0);
    const codes = res.verifiedPortableText.filter((n: any) => n._type === 'code') as any[];
    expect(codes.map((c) => c.language)).toEqual([
      'js',
      'typescript',
      'json',
      'html',
      'css',
      undefined,
      'unknownlang',
      undefined,
    ]);
    expect(codes[0].code).toBe('const x = 1;\nconsole.log(x < 2 && x > 0);');
    expect(codes[2].code).toBe('{"a":[1,2],"b":"<>&"}');
    expect(codes[3].code).toContain('<div class="x">&amp;</div>');
    expect(codes[5].code).toBe('plain fence no lang\nline2');
    expect(codes[6].code).toContain('weird chars');
    expect(codes[7].code).toBe('');
    expect(codes[0].code.endsWith(';')).toBe(true);
  });

  it('blocks code fence with meta (unsupported metadata) without discarding code', () => {
    const md = '```js title="x"\nconsole.log(1)\n```';
    const res = convertBodyToPortableText(md, { sourcePath: 'x.md', extension: '.md' });
    expect(res.blocked).toBe(true);
    expect(
      res.diagnostics.some(
        (d) => d.construct === 'unsupported-code-block-meta' && d.severity === 'error',
      ),
    ).toBe(true);
    expect(
      res.intermediateNodes.some(
        (n: any) => n._type === 'intermediate.codeBlock' && n.code.includes('console.log(1)'),
      ),
    ).toBe(true);
  });

  it('preserves non-empty author body content (no silent drop)', async () => {
    const { documents } = await discoverSources({
      rootDir: root,
      blogDir: path.join(root, 'src/content/blog'),
      authorsDir: path.join(root, 'src/content/authors'),
    });
    const team = documents.find((d) => d.relativePath.endsWith('authors/astro-batavia-team.md'))!;
    const res = normalizeDocument(team);
    const doc = res.document as any;
    expect(doc.bodyMarkdown).toContain('future of the web');
    expect(JSON.stringify(doc.bodyPortableText)).toContain('future of the web');
    expect(Array.isArray(doc.bodyIntermediateNodes)).toBe(true);
    expect(
      res.diagnostics.some((d: any) => d.construct === 'author-body' && d.severity === 'warning'),
    ).toBe(true);
  });
});
