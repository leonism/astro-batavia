import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { MediaReference } from './types.js';
import { collectMedia } from './analyze.js';
import { buildMediaInventory, renderMediaInventoryReportMd } from './media.js';
import { buildImportPlan } from './import/adapter.js';
import { stableStringify } from './utils.js';

async function makeRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'emdash-media-'));
}

function ref(value: string, overrides: Partial<MediaReference> = {}): MediaReference {
  return {
    sourcePath: 'src/content/blog/en/post.mdx',
    locale: 'en',
    slug: 'en/blog/post',
    field: 'heroImage',
    value,
    kind: /^(https?:)?\/\//i.test(value) ? 'external' : 'local',
    missingLocal: false,
    localAvailable: false,
    requiresManualReview: true,
    ...overrides,
  };
}

async function cleanup(root: string): Promise<void> {
  await fs.rm(root, { recursive: true, force: true });
}

describe('Stage 3D-3 media inventory', () => {
  it('discovers post authorImage as a media reference alongside heroImage', () => {
    const post: any = {
      contentType: 'post',
      locale: 'en',
      slug: 'en/blog/x',
      sourcePath: 'src/content/blog/en/x.mdx',
      heroImage: 'https://img.example/hero.jpg',
      heroImageAlt: 'hero',
      authorImage: 'https://img.example/author.jpg',
      intermediateNodes: [],
    };
    const refs = collectMedia(
      [{ source: { relativePath: post.sourcePath } as any, normalized: post }],
      process.cwd(),
    );
    expect(refs.map((r) => r.field)).toEqual(['authorImage', 'heroImage']);
    expect(refs.every((r) => r.kind === 'external')).toBe(true);
  });

  it('classifies external URLs, invalid URLs, unsupported schemes, and ambiguous references', async () => {
    const root = await makeRoot();
    try {
      const { inventory } = buildMediaInventory(
        [
          ref('https://images.example.com/a.jpg?q=80&w=256#frag'),
          ref('http://example.com/b.png', { sourcePath: 'src/content/blog/en/b.mdx' }),
          ref('https://', { sourcePath: 'src/content/blog/en/c.mdx' }),
          ref('ftp://example.com/d.png', { sourcePath: 'src/content/blog/en/d.mdx' }),
          ref('//cdn.example.com/e.png', { sourcePath: 'src/content/blog/en/e.mdx' }),
          ref('data:image/png;base64,AAAA', { sourcePath: 'src/content/blog/en/f.mdx' }),
          ref('   ', { sourcePath: 'src/content/blog/en/g.mdx' }),
        ],
        root,
      );
      const byValue = new Map(inventory.entries.map((e) => [e.value, e]));
      const ext = byValue.get('https://images.example.com/a.jpg?q=80&w=256#frag')!;
      expect(ext.classification).toBe('external-http-url');
      expect(ext.queryPresent).toBe(true);
      expect(ext.fragmentPresent).toBe(true);
      expect(ext.value).toContain('q=80');
      expect(ext.displayValue).toContain('?<redacted>');
      expect(ext.displayValue).not.toContain('q=80');
      expect(byValue.get('https://')!.classification).toBe('invalid-reference');
      expect(byValue.get('ftp://example.com/d.png')!.classification).toBe('unsupported-scheme');
      expect(byValue.get('//cdn.example.com/e.png')!.classification).toBe('ambiguous-reference');
      expect(byValue.get('data:image/png;base64,AAAA')!.classification).toBe('data-uri');
      expect(byValue.get('   ')!.classification).toBe('missing-reference');
      expect(inventory.totals.externalUrlsFetched).toBe(0);
    } finally {
      await cleanup(root);
    }
  });

  it('verifies local assets, detects missing files, and blocks traversal outside the repo', async () => {
    const root = await makeRoot();
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'emdash-outside-'));
    try {
      await fs.mkdir(path.join(root, 'src/content/blog/en'), { recursive: true });
      await fs.writeFile(path.join(root, 'asset.png'), 'asset-bytes');
      await fs.writeFile(path.join(outsideDir, 'outside.png'), 'outside-bytes');
      const traversal = path.relative(
        path.join(root, 'src/content/blog/en'),
        path.join(outsideDir, 'outside.png'),
      );

      const { inventory } = buildMediaInventory(
        [
          ref('asset.png'),
          ref('missing.png', { sourcePath: 'src/content/blog/en/missing.mdx' }),
          ref(traversal, { sourcePath: 'src/content/blog/en/traversal.mdx' }),
        ],
        root,
      );
      const byValue = new Map(inventory.entries.map((e) => [e.value, e]));
      const asset = byValue.get('asset.png')!;
      expect(asset.classification).toBe('local-repo-asset');
      expect(asset.localExists).toBe(true);
      expect(asset.localInsideRepo).toBe(true);
      expect(asset.sizeBytes).toBe('asset-bytes'.length);
      expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(asset.uploadReady).toBe(true);
      expect(asset.proposedR2Key).toBe(`media/${asset.sha256}.png`);

      const missing = byValue.get('missing.png')!;
      expect(missing.classification).toBe('relative-asset-path');
      expect(missing.localExists).toBe(false);
      expect(missing.requiresControlledRetrieval).toBe(true);

      const blocked = byValue.get(traversal)!;
      expect(blocked.localInsideRepo).toBe(false);
      expect(blocked.uploadReady).toBe(false);
      expect(blocked.findings.map((f) => f.code)).toContain('path-traversal-blocked');
    } finally {
      await cleanup(root);
      await cleanup(outsideDir);
    }
  });

  it('handles symlinks inside and outside the repository without escaping it', async () => {
    const root = await makeRoot();
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'emdash-outside-'));
    try {
      await fs.writeFile(path.join(root, 'real.png'), 'real-bytes');
      await fs.writeFile(path.join(outsideDir, 'outside.png'), 'outside-bytes');
      await fs.symlink(path.join(root, 'real.png'), path.join(root, 'inside-link.png'));
      await fs.symlink(path.join(outsideDir, 'outside.png'), path.join(root, 'outside-link.png'));

      const { inventory } = buildMediaInventory(
        [
          ref('inside-link.png'),
          ref('outside-link.png', { sourcePath: 'src/content/blog/en/link.mdx' }),
        ],
        root,
      );
      const byValue = new Map(inventory.entries.map((e) => [e.value, e]));
      const inside = byValue.get('inside-link.png')!;
      expect(inside.symlink).toBe(true);
      expect(inside.symlinkTargetInsideRepo).toBe(true);
      expect(inside.uploadReady).toBe(true);
      expect(inside.sha256).toMatch(/^[0-9a-f]{64}$/);

      const outside = byValue.get('outside-link.png')!;
      expect(outside.symlink).toBe(true);
      expect(outside.symlinkTargetInsideRepo).toBe(false);
      expect(outside.uploadReady).toBe(false);
      expect(outside.findings.map((f) => f.code)).toContain('symlink-escapes-repo');
    } finally {
      await cleanup(root);
      await cleanup(outsideDir);
    }
  });

  it('groups identical local files by SHA-256 and never merges unproven similarity', async () => {
    const root = await makeRoot();
    try {
      await fs.writeFile(path.join(root, 'a.png'), 'same-bytes');
      await fs.writeFile(path.join(root, 'b.png'), 'same-bytes');
      await fs.writeFile(path.join(root, 'c.png'), 'different-bytes');
      await fs.writeFile(path.join(root, 'other.png'), 'other-bytes');

      const { duplicateGroups } = buildMediaInventory(
        [
          ref('a.png'),
          ref('b.png', { sourcePath: 'src/content/blog/en/b.mdx' }),
          ref('c.png', { sourcePath: 'src/content/blog/en/c.mdx' }),
          ref('other.png', { sourcePath: 'src/content/blog/en/d.mdx' }),
        ],
        root,
      );
      const identical = duplicateGroups.filter((g) => g.kind === 'identical-local-file');
      expect(identical).toHaveLength(1);
      expect(identical[0].mergeable).toBe(true);
      expect(identical[0].values).toEqual(['a.png', 'b.png']);

      const similar = duplicateGroups.filter((g) => g.kind === 'unproven-similarity');
      expect(similar.some((g) => g.key === 'other.png' || g.key === 'c.png')).toBe(false);
      expect(duplicateGroups.every((g) => g.kind !== 'unproven-similarity' || !g.mergeable)).toBe(
        true,
      );
    } finally {
      await cleanup(root);
    }
  });

  it('distinguishes repeated URLs from normalized equivalents and preserves query values', async () => {
    const root = await makeRoot();
    try {
      const url = 'https://images.example.com/photo.jpg?q=80&w=256';
      const { duplicateGroups, inventory } = buildMediaInventory(
        [
          ref(url),
          ref(url, { sourcePath: 'src/content/blog/es/post.mdx' }),
          ref('HTTPS://Images.Example.com:443/photo.jpg?q=80&w=256#x', {
            sourcePath: 'src/content/blog/ja/post.mdx',
          }),
          ref('https://images.example.com/photo.jpg?q=90&w=256', {
            sourcePath: 'src/content/blog/en/other.mdx',
          }),
        ],
        root,
      );
      const repeated = duplicateGroups.filter((g) => g.kind === 'repeated-url');
      expect(repeated).toHaveLength(1);
      expect(repeated[0].referenceIds).toHaveLength(2);
      expect(repeated[0].mergeable).toBe(true);

      const normalized = duplicateGroups.filter((g) => g.kind === 'normalized-url-equivalent');
      expect(normalized).toHaveLength(1);
      expect(normalized[0].referenceIds).toHaveLength(3);
      expect(normalized[0].key).not.toContain('q=80');

      // Different query values are never equivalent.
      const queryValues = inventory.entries
        .filter((e) => e.classification === 'external-http-url')
        .map((e) => e.normalizationKey);
      expect(new Set(queryValues).size).toBe(2);
      // Original evidence preserved verbatim.
      expect(inventory.entries.some((e) => e.value === 'https://images.example.com/photo.jpg?q=90&w=256')).toBe(
        true,
      );
    } finally {
      await cleanup(root);
    }
  });

  it('gives distinct deterministic group IDs to different query URLs that share a redacted display key', async () => {
    const root = await makeRoot();
    try {
      const u80 = 'https://images.example.com/photo.jpg?q=80&w=256';
      const u90 = 'https://images.example.com/photo.jpg?q=90&w=256';
      const redactedKey = 'https://images.example.com/photo.jpg?<redacted>';
      const refs = [
        ref(u80, { sourcePath: 'src/content/blog/en/a.mdx' }),
        ref(u80, { sourcePath: 'src/content/blog/es/b.mdx' }),
        ref(u90, { sourcePath: 'src/content/blog/en/c.mdx' }),
        ref(u90, { sourcePath: 'src/content/blog/ja/d.mdx' }),
        ref('HTTPS://Images.Example.com:443/photo.jpg?q=80&w=256#frag', {
          sourcePath: 'src/content/blog/ja/e.mdx',
        }),
        ref('HTTPS://Images.Example.com:443/photo.jpg?q=90&w=256#frag', {
          sourcePath: 'src/content/blog/en/f.mdx',
        }),
      ];
      const first = buildMediaInventory(refs, root);
      const entryById = new Map(first.inventory.entries.map((e) => [e.referenceId, e]));

      const repeated = first.duplicateGroups.filter((g) => g.kind === 'repeated-url');
      expect(repeated).toHaveLength(2);
      expect(new Set(repeated.map((g) => g.key))).toEqual(new Set([redactedKey]));
      expect(new Set(repeated.map((g) => g.groupId)).size).toBe(2);
      for (const g of repeated) {
        expect(g.referenceIds).toHaveLength(2);
        const queries = new Set(
          g.referenceIds.map((id) => new URL(entryById.get(id)!.value).searchParams.get('q')),
        );
        expect(queries.size).toBe(1);
      }

      const normalized = first.duplicateGroups.filter((g) => g.kind === 'normalized-url-equivalent');
      expect(normalized).toHaveLength(2);
      expect(new Set(normalized.map((g) => g.key))).toEqual(new Set([redactedKey]));
      expect(new Set(normalized.map((g) => g.groupId)).size).toBe(2);
      for (const g of normalized) {
        expect(g.referenceIds).toHaveLength(3);
        const queries = new Set(
          g.referenceIds.map((id) => new URL(entryById.get(id)!.value).searchParams.get('q')),
        );
        expect(queries.size).toBe(1);
      }

      // Distinct identities must never collapse into one group.
      const allIds = new Set(first.duplicateGroups.map((g) => g.groupId));
      expect(allIds.size).toBe(first.duplicateGroups.length);

      // Deterministic across rebuilds.
      const second = buildMediaInventory(refs, root);
      expect(stableStringify(first.duplicateGroups)).toBe(stableStringify(second.duplicateGroups));
      expect(stableStringify(first.inventory)).toBe(stableStringify(second.inventory));

      // Human-readable output never exposes raw query values.
      const md = renderMediaInventoryReportMd(first.report);
      expect(md).not.toContain('q=80');
      expect(md).not.toContain('q=90');
      expect(md).not.toContain('w=256');
      expect(md).toContain(redactedKey);
    } finally {
      await cleanup(root);
    }
  });

  it('reports missing alt text and preserved/incomplete attribution without inference', async () => {
    const root = await makeRoot();
    try {
      const { inventory, report } = buildMediaInventory(
        [
          ref('https://img.example/no-alt.jpg'),
          ref('https://img.example/with-alt.jpg', { altText: 'A cat' }),
          ref('https://img.example/licensed.jpg', {
            sourcePath: 'src/content/blog/en/licensed.mdx',
            license: 'https://creativecommons.org/licenses/by/4.0/',
          }),
          ref('https://img.example/full.jpg', {
            sourcePath: 'src/content/blog/en/full.mdx',
            license: 'https://creativecommons.org/licenses/by/4.0/',
            creditText: 'Photo by A',
            creator: 'A',
            copyrightNotice: '© A',
            caption: 'Caption',
          }),
        ],
        root,
      );
      const noAlt = inventory.entries.find((e) => e.value.endsWith('no-alt.jpg'))!;
      expect(noAlt.findings.map((f) => f.code)).toContain('missing-alt-text');
      const withAlt = inventory.entries.find((e) => e.value.endsWith('with-alt.jpg'))!;
      expect(withAlt.findings.map((f) => f.code)).not.toContain('missing-alt-text');
      expect(withAlt.altText).toBe('A cat');

      const licensed = inventory.entries.find((e) => e.value.endsWith('licensed.jpg'))!;
      expect(licensed.license).toContain('creativecommons');
      expect(licensed.findings.map((f) => f.code)).toContain('incomplete-attribution');
      const full = inventory.entries.find((e) => e.value.endsWith('full.jpg'))!;
      expect(full.creditText).toBe('Photo by A');
      expect(full.caption).toBe('Caption');
      expect(full.findings.map((f) => f.code)).not.toContain('incomplete-attribution');
      expect(report.missingMetadata.missingAltText).toHaveLength(3);
      expect(report.missingMetadata.missingAttribution).toHaveLength(1);
    } finally {
      await cleanup(root);
    }
  });

  it('emits deterministic R2 keys, no EmDash media IDs, and stable artifacts across runs', async () => {
    const root = await makeRoot();
    try {
      await fs.writeFile(path.join(root, 'a.png'), 'bytes');
      const refs = [ref('a.png'), ref('https://img.example/x.jpg')];
      const first = buildMediaInventory(refs, root);
      const second = buildMediaInventory(refs, root);
      expect(stableStringify(first.inventory)).toBe(stableStringify(second.inventory));
      expect(stableStringify(first.uploadManifest)).toBe(stableStringify(second.uploadManifest));
      expect(stableStringify(first.report)).toBe(stableStringify(second.report));

      const ready = first.uploadManifest.entries.find((e) => e.status === 'ready')!;
      expect(ready.proposedR2Key).toMatch(/^media\/[0-9a-f]{64}\.png$/);
      expect(ready.emdashMediaId).toBeNull();
      expect(first.uploadManifest.totals.emdashMediaIdsAssigned).toBe(0);
      expect(first.inventory.entries.every((e) => e.emdashMediaId === null)).toBe(true);
      expect(first.report.emdashCompatibility.r2KeyIsNotMediaId).toBe(true);

      const md = renderMediaInventoryReportMd(first.report);
      expect(md).toContain('EmDash media IDs assigned: 0');
      expect(md).not.toContain(root);
      expect(md).not.toContain('q=80');
    } finally {
      await cleanup(root);
    }
  });

  it('integrates with the import plan without fabricating media IDs or import readiness', async () => {
    const root = await makeRoot();
    try {
      await fs.writeFile(path.join(root, 'asset.png'), 'asset-bytes');
      const refs = [ref('asset.png')];
      const inventory = buildMediaInventory(refs, root).inventory;
      const post: any = {
        sourceId: 'post:src/content/blog/en/post.mdx',
        sourcePath: 'src/content/blog/en/post.mdx',
        contentType: 'post',
        locale: 'en',
        slug: 'en/blog/post',
        title: 'Post',
        draft: false,
        categories: [],
        tags: [],
        keywords: [],
        faqs: [],
        verifiedPortableText: [],
        intermediateNodes: [],
        unknownFrontmatter: {},
        heroImage: 'asset.png',
        heroImageAlt: 'alt',
      };
      const manifest: any = {
        version: 1,
        generatedAt: 'deterministic',
        entries: [
          {
            sourceId: post.sourceId,
            contentType: 'post',
            locale: 'en',
            slug: post.slug,
            sourcePath: post.sourcePath,
            sourceHash: 'hash',
            normalizedPayloadHash: 'hash',
            validationStatus: 'valid',
            conversionStatus: 'converted',
            diagnostics: [],
            migrationStatus: 'pending',
          },
        ],
      };
      const { plan, report, mediaImpact } = buildImportPlan({
        manifest,
        posts: [post],
        authors: [],
        reportTranslationCandidatesCount: 0,
        mediaInventory: inventory,
      });
      expect(mediaImpact).toBeTruthy();
      expect(mediaImpact!.mediaReferences).toBe(1);
      expect(mediaImpact!.uploadReady).toBe(1);
      expect(mediaImpact!.mediaDiagnosticsResolved).toBe(0);
      expect(mediaImpact!.importReadyAfter).toBe(0);
      expect(report.totals.eligibleReady).toBe(0);
      expect(report.records.every((r) => r.importReady === false)).toBe(true);

      const rec = plan.records[0];
      expect((rec.payload as any).data.featured_image).toBeUndefined();
      expect(JSON.stringify(rec)).not.toContain('mediaId');
      const heroDiag = rec.unresolved.find((d) => d.construct === 'heroImage')!;
      expect(heroDiag.reason).toContain('Inventory: classification=local-repo-asset');
      expect(heroDiag.reason).toContain('emdashMediaId=unassigned');
    } finally {
      await cleanup(root);
    }
  });
});
