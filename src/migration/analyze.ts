import fs from 'node:fs';
import path from 'node:path';
import type {
  Diagnostic,
  ManifestEntry,
  MediaReference,
  MigrationManifest,
  MigrationReport,
  NormalizedAuthor,
  NormalizedPost,
  SourceDocument,
  TranslationCandidate,
} from './types.js';
import { payloadHash } from './normalize.js';
import { posixPath, stableStringify } from './utils.js';

export function buildManifest(
  entries: Array<{
    source: SourceDocument;
    normalized?: NormalizedPost | NormalizedAuthor;
    diagnostics: Diagnostic[];
    blocked: boolean;
  }>,
): MigrationManifest {
  const manifestEntries: ManifestEntry[] = entries
    .map(({ source, normalized, diagnostics, blocked }) => {
      const contentType = source.kind === 'blog' ? 'post' : 'author';
      const slug = normalized?.slug ?? source.slug ?? source.relativePath;
      const locale = normalized?.contentType === 'post' ? normalized.locale : undefined;
      return {
        sourceId: normalized?.sourceId ?? `${contentType}:${source.relativePath}`,
        contentType: contentType as 'post' | 'author',
        locale,
        slug,
        sourcePath: source.relativePath,
        sourceHash: source.sourceHash,
        normalizedPayloadHash: normalized ? payloadHash(normalized) : '',
        validationStatus: (diagnostics.some((d) => d.severity === 'error')
          ? 'invalid'
          : 'valid') as 'invalid' | 'valid',
        conversionStatus: (blocked ? 'blocked' : 'converted') as 'blocked' | 'converted',
        diagnostics: [...diagnostics].sort((a, b) =>
          (a.severity + a.construct + a.reason).localeCompare(b.severity + b.construct + b.reason),
        ),
        migrationStatus: 'pending' as const,
      };
    })
    .sort((a, b) => a.sourcePath.localeCompare(b.sourcePath));

  return { version: 1, generatedAt: 'deterministic', entries: manifestEntries };
}

export function collectMedia(
  entries: Array<{ source: SourceDocument; normalized?: NormalizedPost | NormalizedAuthor }>,
  rootDir: string,
): MediaReference[] {
  const out: MediaReference[] = [];
  for (const { source, normalized } of entries) {
    if (!normalized) continue;
    if (normalized.contentType === 'post') {
      if (normalized.heroImage)
        out.push(
          postMediaRef(
            source,
            normalized,
            'heroImage',
            normalized.heroImage,
            normalized.heroImageAlt,
            rootDir,
          ),
        );
      if (normalized.authorImage)
        out.push(
          postMediaRef(
            source,
            normalized,
            'authorImage',
            normalized.authorImage,
            undefined,
            rootDir,
          ),
        );
      for (const [i, node] of normalized.intermediateNodes.entries()) {
        if (node._type === 'intermediate.imageReference')
          out.push(
            postMediaRef(
              source,
              normalized,
              `intermediateNodes[${i}]`,
              node.sourcePathOrUrl,
              node.alt,
              rootDir,
            ),
          );
      }
    } else {
      if (normalized.avatar)
        out.push(
          mediaRef(
            source,
            undefined,
            normalized.slug,
            'avatar',
            normalized.avatar,
            undefined,
            rootDir,
          ),
        );
    }
  }
  return out.sort((a, b) =>
    (a.sourcePath + a.field + a.value).localeCompare(b.sourcePath + b.field + b.value),
  );
}

function postMediaRef(
  source: SourceDocument,
  post: NormalizedPost,
  field: string,
  value: string,
  altText: string | undefined,
  rootDir: string,
): MediaReference {
  return {
    ...mediaRef(source, post.locale, post.slug, field, value, altText, rootDir),
    caption: undefined,
    creditText: post.creditText,
    copyrightNotice: post.copyrightNotice,
    creator: post.creator,
    license: post.license,
    acquireLicensePage: post.acquireLicensePage,
  };
}

function mediaRef(
  source: SourceDocument,
  locale: string | undefined,
  slug: string | undefined,
  field: string,
  value: string,
  altText: string | undefined,
  rootDir: string,
): MediaReference {
  const external = isExternalUrl(value);
  const kind: 'local' | 'external' = external ? 'external' : 'local';
  const localAvailable = kind === 'local'
    ? fs.existsSync(path.resolve(rootDir, value.replace(/^\//, '')))
    : false;
  const missingLocal = kind === 'local' && !localAvailable;
  const ext = value.split('?')[0]?.split('#')[0]?.split('.').pop()?.toLowerCase();
  return {
    sourcePath: source.relativePath,
    locale,
    slug,
    field,
    value,
    altText,
    kind,
    missingLocal,
    localAvailable,
    mediaType: ext && ext !== value.toLowerCase() ? ext : undefined,
    requiresManualReview: missingLocal || kind === 'external',
  };
}

function isExternalUrl(v: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(v) || v.startsWith('//') || /^(mailto|data|tel):/i.test(v);
}

export function buildTranslationCandidates(posts: NormalizedPost[]): TranslationCandidate[] {
  const map = new Map<string, TranslationCandidate>();
  for (const post of posts) {
    const key = translationKey(post);
    const existing = map.get(key) ?? {
      key,
      locales: {},
      collisions: [],
      missingLocales: [],
      inconsistent: [],
      verified: false as const,
    };
    const entry = {
      sourcePath: post.sourcePath,
      sourceId: post.sourceId,
      slug: post.slug,
      title: post.title,
    };
    const prev = existing.locales[post.locale];
    if (prev) {
      existing.collisions.push({
        locale: post.locale,
        kept: prev,
        dropped: entry,
        reason: 'duplicate-locale-key',
      });
      existing.inconsistent.push(`collision:${post.locale}:${prev.slug}<>${entry.slug}`);
      // keep deterministic: keep lexicographically first repo source path
      if ((entry.sourcePath + entry.sourceId).localeCompare(prev.sourcePath + prev.sourceId) < 0) {
        existing.locales[post.locale] = entry;
        existing.collisions[existing.collisions.length - 1] = {
          locale: post.locale,
          kept: entry,
          dropped: prev,
          reason: 'duplicate-locale-key',
        };
      }
    } else {
      existing.locales[post.locale] = entry;
    }
    map.set(key, existing);
  }
  const locales = ['en', 'es', 'ja'];
  for (const cand of map.values()) {
    cand.missingLocales = locales.filter((l) => !cand.locales[l]);
    const tails = new Set(
      Object.values(cand.locales).map((v) => v.slug.split('/').pop() ?? v.slug),
    );
    if (tails.size > 1) cand.inconsistent.push(`slug-tail-mismatch:${[...tails].sort().join('|')}`);
    cand.inconsistent = [...new Set(cand.inconsistent)].sort();
    cand.collisions.sort((a, b) =>
      (a.locale + a.kept.sourceId + a.dropped.sourceId).localeCompare(
        b.locale + b.kept.sourceId + b.dropped.sourceId,
      ),
    );
  }
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
}

function translationKey(post: NormalizedPost): string {
  // Candidate key only: filename/slug tail. Not proof of equivalence.
  const tail = post.slug.split('/').pop() ?? post.slug;
  return tail;
}

export function buildReport(args: {
  sources: SourceDocument[];
  normalized: Array<{
    source: SourceDocument;
    normalized?: NormalizedPost | NormalizedAuthor;
    diagnostics: Diagnostic[];
    blocked: boolean;
  }>;
  manifest: MigrationManifest;
  media: MediaReference[];
  translationCandidates: TranslationCandidate[];
  authors: NormalizedAuthor[];
}): MigrationReport {
  const diagnostics = args.normalized.flatMap((n) => n.diagnostics);
  const byLocale: Record<string, number> = {};
  const byFormat: Record<string, number> = {};
  for (const s of args.sources) {
    const loc = s.locale ?? 'unknown';
    byLocale[loc] = (byLocale[loc] ?? 0) + 1;
    byFormat[s.extension] = (byFormat[s.extension] ?? 0) + 1;
  }
  const authorNames = new Set(args.authors.map((a) => a.name.trim().toLowerCase()));
  const authorSlugs = new Set(args.authors.map((a) => a.slug.trim().toLowerCase()));
  const missingAuthorRefs = new Set<string>();
  for (const n of args.normalized) {
    if (n.normalized?.contentType === 'post') {
      const ref = n.normalized.authorRef?.trim().toLowerCase();
      if (ref && !authorNames.has(ref) && !authorSlugs.has(ref))
        missingAuthorRefs.add(n.normalized.authorRef!.trim());
    }
  }
  const ids = args.manifest.entries.map((e) => e.sourceId);
  const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i);

  const validationErrorConstructs = new Set([
    'frontmatter',
    'title',
    'description',
    'pubDate',
    'categories',
    'tags',
    'draft',
    'locale',
    'slug',
    'name',
    'bio',
    'editDate',
  ]);
  const validationErrors = diagnostics.filter(
    (d) => d.severity === 'error' && validationErrorConstructs.has(d.construct),
  ).length;
  const conversionErrors = diagnostics.filter(
    (d) => d.severity === 'error' && !validationErrorConstructs.has(d.construct),
  ).length;
  const unsupportedConstructs = conversionErrors; // all non-validation conversion/construct errors

  return {
    totals: {
      discovered: args.sources.length,
      byLocale,
      byFormat,
      valid: args.manifest.entries.filter((e) => e.validationStatus === 'valid').length,
      invalid: args.manifest.entries.filter((e) => e.validationStatus === 'invalid').length,
      converted: args.manifest.entries.filter((e) => e.conversionStatus === 'converted').length,
      blocked: args.manifest.entries.filter((e) => e.conversionStatus === 'blocked').length,
      validationErrors,
      conversionErrors,
      unsupportedConstructs,
      missingAuthorReferences: missingAuthorRefs.size,
      duplicateIdentifiers: new Set(dupIds).size,
      translationCandidates: args.translationCandidates.length,
      missingTranslationVariants: args.translationCandidates.filter(
        (c) => c.missingLocales.length > 0,
      ).length,
      mediaReferences: args.media.length,
      warnings: diagnostics.filter((d) => d.severity === 'warning').length,
      errors: diagnostics.filter((d) => d.severity === 'error').length,
    },
    diagnostics: diagnostics.sort((a, b) =>
      (a.sourcePath + a.construct + a.reason).localeCompare(b.sourcePath + b.construct + b.reason),
    ),
    media: args.media,
    translationCandidates: args.translationCandidates,
    documents: args.manifest.entries.map((e) => ({
      sourcePath: e.sourcePath,
      contentType: e.contentType,
      locale: e.locale,
      slug: e.slug,
      validationStatus: e.validationStatus,
      conversionStatus: e.conversionStatus,
      diagnosticsCount: e.diagnostics.length,
    })),
  };
}
