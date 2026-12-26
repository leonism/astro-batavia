import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildBylineResolution } from './byline.js';
import {
  loadBylineAdjudicationFile,
  parseBylineAdjudicationFile,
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
  const parsed = parseBylineAdjudicationFile({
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
  if (!parsed.file || parsed.diagnostics.some((d) => d.severity === 'error')) {
    throw new Error('test baseFile invalid: ' + JSON.stringify(parsed.diagnostics));
  }
  return parsed.file;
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
      parseBylineAdjudicationFile({
        version: 1,
        stage: '3e2-byline-adjudication',
        generatedAt: 'deterministic',
        decisions: [
          { ...baseFile('approved').decisions[0] },
          { ...baseFile('approved').decisions[0], decisionId: 'd2' },
        ],
      }).file!,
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

  it('rejects omitted or empty evidence fields', () => {
    const ev = evidence([post('en')]);
    const omitted = parseBylineAdjudicationFile({
      version: 1,
      stage: '3e2-byline-adjudication',
      generatedAt: 'deterministic',
      decisions: [
        {
          ...baseFile('pending').decisions[0],
          locale: undefined,
          slug: undefined,
          authorRef: undefined,
          authorURL: undefined,
        },
      ],
    });
    expect(omitted.file).toBeNull();
    expect(omitted.diagnostics.some((d) => d.reason.includes('"locale"'))).toBe(true);
    expect(omitted.diagnostics.some((d) => d.reason.includes('"authorURL"'))).toBe(true);

    const empty = parseBylineAdjudicationFile({
      version: 1,
      stage: '3e2-byline-adjudication',
      generatedAt: 'deterministic',
      decisions: [
        {
          ...baseFile('pending').decisions[0],
          locale: '',
          slug: '   ',
          authorRef: '',
          authorURL: '',
        },
      ],
    });
    expect(empty.file).toBeNull();
    expect(empty.diagnostics.filter((d) => d.severity === 'error').length).toBeGreaterThanOrEqual(
      4,
    );

    const vals = validateBylineAdjudications(
      {
        version: 1,
        stage: '3e2-byline-adjudication',
        generatedAt: 'deterministic',
        decisions: [
          {
            ...baseFile('pending').decisions[0],
            locale: '',
            slug: '',
            authorRef: '',
            authorURL: '',
          },
        ],
      } as any,
      [author()],
      ev.posts,
      ev.refs,
    );
    expect(vals[0].valid).toBe(false);
    expect(vals[0].applicable).toBe(false);
  });

  it('rejects invalid root JSON structures and invalid decisions arrays', async () => {
    const badRoot = parseBylineAdjudicationFile([]);
    expect(badRoot.file).toBeNull();
    expect(badRoot.diagnostics.some((d) => d.reason.includes('root must be an object'))).toBe(true);

    const badArray = parseBylineAdjudicationFile({
      version: 1,
      stage: '3e2-byline-adjudication',
      generatedAt: 'deterministic',
      decisions: {},
    });
    expect(badArray.file).toBeNull();
    expect(
      badArray.diagnostics.some((d) => d.reason.includes('"decisions" must be an array')),
    ).toBe(true);

    const badVersion = parseBylineAdjudicationFile({
      version: 2,
      stage: '3e2-byline-adjudication',
      generatedAt: 'deterministic',
      decisions: [],
    });
    expect(badVersion.file).toBeNull();

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'byline-adj-schema-'));
    const p = path.join(dir, 'byline-adjudication.json');
    await fs.writeFile(
      p,
      JSON.stringify({
        version: 1,
        stage: '3e2-byline-adjudication',
        generatedAt: 'deterministic',
        decisions: {},
      }),
      'utf8',
    );
    const loaded = await loadBylineAdjudicationFile(p, { required: true });
    expect(loaded.file).toBeNull();
    expect(loaded.diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });

  it('rejects unsupported decision status (no silent pending coercion)', () => {
    const parsed = parseBylineAdjudicationFile({
      version: 1,
      stage: '3e2-byline-adjudication',
      generatedAt: 'deterministic',
      decisions: [{ ...baseFile('pending').decisions[0], status: 'approved-but-not-really' }],
    });
    expect(parsed.file).toBeNull();
    expect(parsed.diagnostics.some((d) => d.reason.includes('unsupported status'))).toBe(true);
  });

  it('rejects mismatched target slug/source ID pair', () => {
    const ev = evidence([post('en')]);
    const vals = validateBylineAdjudications(
      baseFile('approved', {
        targetSourceId: 'author:michael-rodriguez',
        targetSlug: 'wrong-slug',
      }),
      [author()],
      ev.posts,
      ev.refs,
    );
    expect(vals[0].valid).toBe(false);
    expect(vals[0].applicable).toBe(false);
    expect(
      vals[0].diagnostics.some(
        (d) => d.construct === 'byline-adjudication-contradictory' || d.reason.includes('mismatch'),
      ),
    ).toBe(true);
  });

  it(
    'propagates adjudication input errors into readiness/import status once (no double-count)',
    { timeout: 120000 },
    async () => {
      const { runImportPlanDryRun } = await import('./run.js');
      const root = process.cwd();
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'byline-adj-run-'));
      const bad = path.join(dir, 'bad.json');
      await fs.writeFile(
        bad,
        JSON.stringify({
          version: 1,
          stage: '3e2-byline-adjudication',
          generatedAt: 'deterministic',
          decisions: {},
        }),
        'utf8',
      );
      const res = await runImportPlanDryRun({
        rootDir: root,
        outDir: path.join(dir, 'out'),
        bylineAdjudicationPath: bad,
      });
      expect(res.exitCode).toBe(1);
      const matching = res.report.diagnostics.filter(
        (d: any) =>
          d.construct === 'byline-adjudication-input' &&
          d.severity === 'error' &&
          String(d.reason).includes('decisions'),
      );
      expect(matching).toHaveLength(1);
      const readiness = JSON.parse(
        await fs.readFile(path.join(dir, 'out', 'migration-readiness-report.json'), 'utf8'),
      );
      const importReport = JSON.parse(
        await fs.readFile(path.join(dir, 'out', 'import-report.json'), 'utf8'),
      );
      const importMatching = (importReport.diagnostics || []).filter(
        (d: any) =>
          d.construct === 'byline-adjudication-input' &&
          d.severity === 'error' &&
          String(d.reason).includes('decisions'),
      );
      expect(importMatching).toHaveLength(1);
      expect(readiness.totals.recordsAssessed).toBe(89);
    },
  );

  it(
    'migration dry-run fails closed on malformed adjudication and records diagnostic once across artifacts',
    { timeout: 120000 },
    async () => {
      const { runMigrationDryRun } = await import('../run.js');
      const root = process.cwd();
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'byline-adj-mig-run-'));
      const bad = path.join(dir, 'bad.json');
      await fs.writeFile(bad, '{not json', 'utf8');
      const res = await runMigrationDryRun({
        rootDir: root,
        outDir: path.join(dir, 'out'),
        bylineAdjudicationPath: bad,
      });
      expect(res.exitCode).toBe(1);
      const isFatal = (d: any) =>
        d.construct === 'byline-adjudication-input' &&
        d.severity === 'error' &&
        String(d.reason).includes('Failed to read/parse');
      const report = JSON.parse(
        await fs.readFile(path.join(dir, 'out', 'migration-report.json'), 'utf8'),
      );
      const diagnostics = JSON.parse(
        await fs.readFile(path.join(dir, 'out', 'migration-diagnostics.json'), 'utf8'),
      );
      const reportMd = await fs.readFile(path.join(dir, 'out', 'migration-report.md'), 'utf8');
      const readiness = JSON.parse(
        await fs.readFile(path.join(dir, 'out', 'migration-readiness-report.json'), 'utf8'),
      );
      const exceptions = JSON.parse(
        await fs.readFile(path.join(dir, 'out', 'migration-exceptions.json'), 'utf8'),
      );
      expect(report.diagnostics.filter(isFatal)).toHaveLength(1);
      expect(diagnostics.filter(isFatal)).toHaveLength(1);
      expect(report.totals.errors).toBe(
        report.diagnostics.filter((d: any) => d.severity === 'error').length,
      );
      expect(reportMd).toContain('- Errors: ' + report.totals.errors);
      const fatalException = (exceptions.exceptions || []).filter(
        (e: any) =>
          e.sourcePath === bad &&
          e.construct === 'byline-adjudication-input' &&
          String(e.originalDiagnostic?.reason).includes('Failed to read/parse'),
      );
      expect(fatalException).toHaveLength(1);
      expect(readiness.totals).toBeTruthy();
    },
  );

  it(
    'valid JSON with mismatched evidence fails closed once (no duplicate validation diagnostics)',
    { timeout: 120000 },
    async () => {
      const { runImportPlanDryRun } = await import('./run.js');
      const { runMigrationDryRun } = await import('../run.js');
      const root = process.cwd();
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'byline-adj-mismatch-'));
      const bad = path.join(dir, 'bad.json');
      const decision = { ...baseFile('approved').decisions[0], authorRef: 'Wrong Person' };
      await fs.writeFile(
        bad,
        JSON.stringify(
          {
            version: 1,
            stage: '3e2-byline-adjudication',
            generatedAt: 'deterministic',
            decisions: [decision],
          },
          null,
          2,
        ),
        'utf8',
      );

      const imp = await runImportPlanDryRun({
        rootDir: root,
        outDir: path.join(dir, 'imp'),
        bylineAdjudicationPath: bad,
      });
      expect(imp.exitCode).toBe(1);
      const impMatches = imp.report.diagnostics.filter(
        (d: any) =>
          d.construct === 'byline-adjudication-invalid' &&
          String(d.reason).includes('authorRef mismatch'),
      );
      const bylineMatches = imp.byline.report.diagnostics.filter(
        (d: any) =>
          d.construct === 'byline-adjudication-invalid' &&
          String(d.reason).includes('authorRef mismatch'),
      );
      expect(bylineMatches.length).toBe(1);
      expect(impMatches).toHaveLength(0);
      const impReadinessReport = JSON.parse(
        await fs.readFile(path.join(dir, 'imp', 'migration-readiness-report.json'), 'utf8'),
      );
      const impExceptions = JSON.parse(
        await fs.readFile(path.join(dir, 'imp', 'migration-exceptions.json'), 'utf8'),
      );
      const isMismatch = (d: any) =>
        d.construct === 'byline-adjudication-invalid' &&
        String(d.reason).includes('authorRef mismatch');
      const impExMatches = (impExceptions.exceptions || []).filter(
        (e: any) =>
          e.construct === 'byline-adjudication-invalid' &&
          String(e.originalDiagnostic?.reason).includes('authorRef mismatch'),
      );
      expect(impExMatches).toHaveLength(1);
      expect(impReadinessReport.totals.exceptions).toBe(impExceptions.exceptions.length);

      const mig = await runMigrationDryRun({
        rootDir: root,
        outDir: path.join(dir, 'mig'),
        bylineAdjudicationPath: bad,
      });
      expect(mig.exitCode).toBe(1);
      const migReport = JSON.parse(
        await fs.readFile(path.join(dir, 'mig', 'migration-report.json'), 'utf8'),
      );
      const migDiag = JSON.parse(
        await fs.readFile(path.join(dir, 'mig', 'migration-diagnostics.json'), 'utf8'),
      );
      expect(migReport.diagnostics.filter(isMismatch)).toHaveLength(1);
      expect(migDiag.filter(isMismatch)).toHaveLength(1);
      const exceptions = JSON.parse(
        await fs.readFile(path.join(dir, 'mig', 'migration-exceptions.json'), 'utf8'),
      );
      const exMatches = (exceptions.exceptions || []).filter(
        (e: any) =>
          e.construct === 'byline-adjudication-invalid' &&
          String(e.originalDiagnostic?.reason).includes('authorRef mismatch'),
      );
      expect(exMatches).toHaveLength(1);
      const ex = exMatches[0];
      expect(ex.scope).toBe('record');
      expect(ex.sourceId).toBe('post:en:en/blog/future-of-artificial-intelligence');
      expect(ex.sourcePath).toBe('src/content/blog/en/future-of-artificial-intelligence.mdx');
      expect(ex.originalDiagnostic).toEqual(bylineMatches[0]);
      const migReadinessReport = JSON.parse(
        await fs.readFile(path.join(dir, 'mig', 'migration-readiness-report.json'), 'utf8'),
      );
      expect(migReadinessReport.totals.exceptions).toBe(exceptions.exceptions.length);
      expect(exceptions.totals.exceptions).toBe(exceptions.exceptions.length);
      const affectedRecord = migReadinessReport.records.find(
        (r: any) => r.sourceId === ex.sourceId,
      );
      expect(affectedRecord).toBeTruthy();
      expect(affectedRecord.blockingExceptionIds).toContain(ex.exceptionId);
      expect(affectedRecord.contentReadiness).toBe('blocked');
      expect(migReport.totals.errors).toBe(
        migReport.diagnostics.filter((d: any) => d.severity === 'error').length,
      );
    },
  );
});
