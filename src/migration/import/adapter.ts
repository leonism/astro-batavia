import { createHash } from 'node:crypto';
import type { Diagnostic, MigrationManifest, NormalizedAuthor, NormalizedPost } from '../types.js';
import type {
  EmDashBylineCreatePayload,
  EmDashPostCreatePayload,
  ImportPlan,
  ImportReport,
  PlannedRecord,
} from './types.js';
import { stableStringify } from '../utils.js';

const ADAPTER = 'emdash-stage-3b/v1' as const;
const TARGET = {
  name: 'emdash' as const,
  emdashVersion: '1.8.0' as const,
  evidence: [
    'PR #130 PoC pin: emdash@1.8.0, @emdash-cms/cloudflare@1.8.0 (origin/codex/emdash-stage-1-poc:package.json)',
    'emdash@1.8.0 openapi/content schemas: contentCreateBody/contentUpdateBody/contentItemSchema (package/dist/astro/routes/api/openapi.json.mjs + entry-lock-*.mjs)',
    'emdash@1.8.0 default seed: posts collection fields title(string,required), featured_image(image), content(portableText), excerpt(text); taxonomies category/tag (package/dist/default-D-CbWGBh.mjs)',
  ],
};

export function buildImportPlan(input: {
  manifest: MigrationManifest;
  posts: NormalizedPost[];
  authors: NormalizedAuthor[];
  reportTranslationCandidatesCount: number;
}): { plan: ImportPlan; report: ImportReport } {
  const diagnostics: Diagnostic[] = [];
  const records: PlannedRecord[] = [];
  const postsById = new Map(input.posts.map((p) => [p.sourceId, p]));
  const authorsById = new Map(input.authors.map((a) => [a.sourceId, a]));

  for (const entry of input.manifest.entries) {
    const base = {
      sourceId: entry.sourceId,
      sourcePath: entry.sourcePath,
      contentType: entry.contentType,
    };
    const idempotency = {
      key: makeIdempotencyKey(entry.sourceId, entry.sourceHash),
      sourceId: entry.sourceId,
      sourceHash: entry.sourceHash,
      adapter: ADAPTER,
    };

    if (entry.validationStatus === 'invalid' || entry.conversionStatus === 'blocked') {
      records.push({
        ...base,
        eligibility: 'excluded',
        reason: 'blocked-or-invalid-in-stage-3a',
        idempotency,
        mapping: mappingFor(entry, idempotency.key),
        unresolved: [],
        preserved: { sourceHash: entry.sourceHash, diagnostics: entry.diagnostics },
      });
      continue;
    }

    if (entry.contentType === 'post') {
      const post = postsById.get(entry.sourceId);
      if (!post) {
        records.push(missingNormalized(base, idempotency, 'normalized-post-missing'));
        diagnostics.push(
          diag(
            entry.sourcePath,
            entry.locale,
            entry.slug,
            'import-input',
            'error',
            'Normalized post missing for manifest entry',
            'Regenerate Stage 3A output.',
          ),
        );
        continue;
      }
      records.push(adaptPost(post, entry.sourceHash, idempotency, diagnostics));
      continue;
    }

    if (entry.contentType === 'author') {
      const author = authorsById.get(entry.sourceId);
      if (!author) {
        records.push(missingNormalized(base, idempotency, 'normalized-author-missing'));
        diagnostics.push(
          diag(
            entry.sourcePath,
            undefined,
            entry.slug,
            'import-input',
            'error',
            'Normalized author missing for manifest entry',
            'Regenerate Stage 3A output.',
          ),
        );
        continue;
      }
      records.push(adaptAuthor(author, entry.sourceHash, idempotency, diagnostics));
      continue;
    }

    records.push({
      ...base,
      eligibility: 'unsupported',
      reason: 'unknown-content-type',
      idempotency,
      mapping: mappingFor(entry, idempotency.key),
      unresolved: [],
      preserved: {},
    });
  }

  records.sort((a, b) => (a.sourcePath + a.sourceId).localeCompare(b.sourcePath + b.sourceId));
  const plan: ImportPlan = { version: 1, generatedAt: 'deterministic', target: TARGET, records };

  const report: ImportReport = {
    totals: {
      discovered: records.length,
      eligible: records.filter((r) => r.eligibility === 'eligible').length,
      excluded: records.filter((r) => r.eligibility === 'excluded').length,
      unsupported: records.filter((r) => r.eligibility === 'unsupported').length,
      postsEligible: records.filter((r) => r.eligibility === 'eligible' && r.contentType === 'post')
        .length,
      authorsEligible: records.filter(
        (r) => r.eligibility === 'eligible' && r.contentType === 'author',
      ).length,
      blockedBySource: input.manifest.entries.filter(
        (e) => e.validationStatus === 'invalid' || e.conversionStatus === 'blocked',
      ).length,
      unresolvedFields: records.reduce((n, r) => n + r.unresolved.length, 0),
      translationCandidatesUnverified: input.reportTranslationCandidatesCount,
    },
    diagnostics,
    records: records.map((r) => ({
      sourcePath: r.sourcePath,
      sourceId: r.sourceId,
      contentType: r.contentType,
      eligibility: r.eligibility,
      reason: r.reason,
      idempotencyKey: r.idempotency.key,
    })),
  };

  // determinism guard: duplicate idempotency keys
  const seen = new Map<string, string>();
  for (const r of records) {
    const prev = seen.get(r.idempotency.key);
    if (prev && prev !== r.sourceId) {
      diagnostics.push(
        diag(
          r.sourcePath,
          undefined,
          undefined,
          'idempotency-collision',
          'error',
          `Idempotency key collision: ${r.idempotency.key} (${prev} vs ${r.sourceId})`,
          'Investigate source identity.',
        ),
      );
    }
    seen.set(r.idempotency.key, r.sourceId);
  }

  return { plan, report };
}

function adaptPost(
  post: NormalizedPost,
  sourceHash: string,
  idempotency: PlannedRecord['idempotency'],
  diagnostics: Diagnostic[],
): PlannedRecord {
  const unresolved: Diagnostic[] = [];
  if (post.intermediateNodes.length > 0) {
    unresolved.push(
      diag(
        post.sourcePath,
        post.locale,
        post.slug,
        'intermediate-nodes',
        'error',
        'Post has intermediate nodes; must be excluded from import-ready payload.',
        'Resolve/verify schema mapping first.',
      ),
    );
  }

  // Unresolved mappings (preserved, not invented)
  if (post.authorRef)
    unresolved.push(
      diag(
        post.sourcePath,
        post.locale,
        post.slug,
        'authorRef',
        'warning',
        `Author reference \"${post.authorRef}\" preserved but not mapped to EmDash bylineId (no remote byline lookup/creation).`,
        'Create/resolve byline in EmDash, then map by sourceId->bylineId.',
      ),
    );
  if (post.heroImage)
    unresolved.push(
      diag(
        post.sourcePath,
        post.locale,
        post.slug,
        'heroImage',
        'warning',
        `heroImage \"${post.heroImage}\" preserved as media reference; not uploaded/mapped to EmDash media ID.`,
        'Upload to R2/EmDash media in later stage, then map image field.',
      ),
    );
  if (post.heroImageAlt)
    unresolved.push(
      diag(
        post.sourcePath,
        post.locale,
        post.slug,
        'heroImageAlt',
        'warning',
        'heroImageAlt preserved; featured_image mapping unresolved.',
        'Map with verified EmDash image field shape.',
      ),
    );
  if (post.unknownFrontmatter && Object.keys(post.unknownFrontmatter).length > 0) {
    unresolved.push(
      diag(
        post.sourcePath,
        post.locale,
        post.slug,
        'unknownFrontmatter',
        'warning',
        `Unknown frontmatter preserved (keys: ${Object.keys(post.unknownFrontmatter).sort().join(', ')}).`,
        'Review manually before import.',
      ),
    );
  }
  for (const f of [
    'comment',
    'readingTime',
    'keywords',
    'faqs',
    'review',
    'license',
    'acquireLicensePage',
    'creditText',
    'copyrightNotice',
    'creator',
    'authorImage',
    'authorURL',
    'editDate',
  ] as const) {
    const v = (post as any)[f];
    const has = Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== '';
    if (has)
      unresolved.push(
        diag(
          post.sourcePath,
          post.locale,
          post.slug,
          f,
          'warning',
          `Field \"${f}\" preserved but no verified EmDash posts-field mapping in default schema.`,
          'Map via custom field/byline/seo only after schema verification.',
        ),
      );
  }

  const seo: NonNullable<EmDashPostCreatePayload['seo']> = {};
  if (post.description) seo.description = post.description;
  if (post.seo?.canonicalURL) seo.canonical = post.seo.canonicalURL;
  if (post.seo?.robots && /noindex/i.test(post.seo.robots)) seo.noIndex = true;
  // seo.image intentionally not mapped from local path

  const taxonomies: Record<string, string[]> = {};
  if (post.categories.length) taxonomies.category = [...post.categories];
  if (post.tags.length) taxonomies.tag = [...post.tags];

  const payload: EmDashPostCreatePayload = {
    data: {
      title: post.title,
      content: post.verifiedPortableText,
      excerpt: post.description ?? '',
      // featured_image omitted: no verified media ID mapping
    },
    slug: post.slug,
    status: 'draft',
    locale: post.locale,
    ...(Object.keys(seo).length ? { seo } : {}),
    ...(Object.keys(taxonomies).length ? { taxonomies } : {}),
    ...(post.pubDate ? { publishedAt: post.pubDate } : {}),
    ...(post.pubDate ? { createdAt: post.pubDate } : {}),
  };

  diagnostics.push(...unresolved.filter((d) => d.severity === 'error'));

  const excluded = post.intermediateNodes.length > 0;
  return {
    sourceId: post.sourceId,
    sourcePath: post.sourcePath,
    contentType: 'post',
    eligibility: excluded ? 'excluded' : 'eligible',
    reason: excluded ? 'has-intermediate-nodes' : undefined,
    idempotency,
    mapping: {
      sourceId: post.sourceId,
      sourcePath: post.sourcePath,
      sourceHash,
      contentType: 'post',
      targetCollection: 'posts',
      targetKind: 'content',
      plannedRecordId: `plan:content:posts:${post.sourceId}`,
      idempotencyKey: idempotency.key,
    },
    payload,
    unresolved,
    preserved: {
      authorRef: post.authorRef,
      heroImage: post.heroImage,
      heroImageAlt: post.heroImageAlt,
      unknownFrontmatter: post.unknownFrontmatter,
      seoSource: post.seo,
      draftSource: post.draft,
      comment: post.comment,
      readingTime: post.readingTime,
      keywords: post.keywords,
      faqs: post.faqs,
      review: post.review,
      license: post.license,
      acquireLicensePage: post.acquireLicensePage,
      creditText: post.creditText,
      copyrightNotice: post.copyrightNotice,
      creator: post.creator,
      authorImage: post.authorImage,
      authorURL: post.authorURL,
      editDate: post.editDate,
    },
  };
}

function adaptAuthor(
  author: NormalizedAuthor,
  sourceHash: string,
  idempotency: PlannedRecord['idempotency'],
  diagnostics: Diagnostic[],
): PlannedRecord {
  const unresolved: Diagnostic[] = [];
  if (author.bioIntermediateNodes.length > 0 || author.bodyIntermediateNodes.length > 0) {
    unresolved.push(
      diag(
        author.sourcePath,
        author.locale,
        author.slug,
        'intermediate-nodes',
        'error',
        'Author has intermediate nodes; excluded.',
        'Resolve mapping.',
      ),
    );
  }
  if (author.avatar)
    unresolved.push(
      diag(
        author.sourcePath,
        author.locale,
        author.slug,
        'avatar',
        'warning',
        'Avatar preserved but no media upload/byline avatarMediaId mapping performed.',
        'Upload media and map byline avatarMediaId in later stage.',
      ),
    );
  if (author.bodyMarkdown)
    unresolved.push(
      diag(
        author.sourcePath,
        author.locale,
        author.slug,
        'bodyMarkdown',
        'warning',
        'Author body preserved; not mapped to EmDash byline create body.',
        'Manual review/map.',
      ),
    );
  if (author.social && Object.keys(author.social).length > 0)
    unresolved.push(
      diag(
        author.sourcePath,
        author.locale,
        author.slug,
        'social',
        'warning',
        'Social links preserved but no verified byline field mapping.',
        'Map via custom fields after schema verification.',
      ),
    );
  if (author.role)
    unresolved.push(
      diag(
        author.sourcePath,
        author.locale,
        author.slug,
        'role',
        'warning',
        'Role preserved but no verified byline field mapping.',
        'Map via custom fields after schema verification.',
      ),
    );

  const payload: EmDashBylineCreatePayload = {
    slug: author.slug,
    displayName: author.name,
    bio: author.bio,
    isGuest: true,
    ...(author.locale ? { locale: author.locale } : {}),
  };

  diagnostics.push(...unresolved.filter((d) => d.severity === 'error'));
  const excluded =
    author.bioIntermediateNodes.length > 0 || author.bodyIntermediateNodes.length > 0;
  return {
    sourceId: author.sourceId,
    sourcePath: author.sourcePath,
    contentType: 'author',
    eligibility: excluded ? 'excluded' : 'eligible',
    reason: excluded ? 'has-intermediate-nodes' : undefined,
    idempotency,
    mapping: {
      sourceId: author.sourceId,
      sourcePath: author.sourcePath,
      sourceHash,
      contentType: 'author',
      targetKind: 'byline-profile',
      plannedRecordId: `plan:byline:${author.sourceId}`,
      idempotencyKey: idempotency.key,
    },
    payload,
    unresolved,
    preserved: {
      avatar: author.avatar,
      role: author.role,
      social: author.social,
      bodyMarkdown: author.bodyMarkdown,
      bodyPortableText: author.bodyPortableText,
      unknownFrontmatter: author.unknownFrontmatter,
    },
  };
}

function mappingFor(
  entry: {
    sourceId: string;
    sourcePath: string;
    sourceHash: string;
    contentType: 'post' | 'author';
  },
  idempotencyKey: string,
): PlannedRecord['mapping'] {
  return {
    sourceId: entry.sourceId,
    sourcePath: entry.sourcePath,
    sourceHash: entry.sourceHash,
    contentType: entry.contentType,
    targetCollection: entry.contentType === 'post' ? 'posts' : undefined,
    targetKind: entry.contentType === 'post' ? 'content' : 'byline-profile',
    plannedRecordId: `plan:${entry.contentType}:${entry.sourceId}`,
    idempotencyKey,
  };
}

function missingNormalized(
  base: { sourceId: string; sourcePath: string; contentType: 'post' | 'author' },
  idempotency: PlannedRecord['idempotency'],
  reason: string,
): PlannedRecord {
  return {
    ...base,
    eligibility: 'unsupported',
    reason,
    idempotency,
    mapping: {
      sourceId: base.sourceId,
      sourcePath: base.sourcePath,
      sourceHash: idempotency.sourceHash,
      contentType: base.contentType,
      targetCollection: base.contentType === 'post' ? 'posts' : undefined,
      targetKind: base.contentType === 'post' ? 'content' : 'byline-profile',
      plannedRecordId: `plan:${base.contentType}:${base.sourceId}`,
      idempotencyKey: idempotency.key,
    },
    unresolved: [],
    preserved: {},
  };
}

function makeIdempotencyKey(sourceId: string, sourceHash: string): string {
  return createHash('sha256').update(`${ADAPTER}\n${sourceId}\n${sourceHash}`).digest('hex');
}

function diag(
  sourcePath: string,
  locale: string | undefined,
  slug: string | undefined,
  construct: string,
  severity: 'warning' | 'error',
  reason: string,
  remediation: string,
): Diagnostic {
  return { sourcePath, locale, slug, construct, severity, reason, remediation };
}

export function assertPayloadInvariants(plan: ImportPlan): Diagnostic[] {
  const out: Diagnostic[] = [];
  const seen = new Set<string>();
  for (const r of plan.records) {
    if (seen.has(r.idempotency.key))
      out.push(
        diag(
          r.sourcePath,
          undefined,
          undefined,
          'idempotency-duplicate',
          'error',
          `Duplicate idempotency key ${r.idempotency.key}`,
          'Fix identity derivation.',
        ),
      );
    seen.add(r.idempotency.key);

    if (r.eligibility === 'eligible' && r.contentType === 'post') {
      const p = r.payload as EmDashPostCreatePayload;
      if (!p?.data || typeof p.data.title !== 'string' || !p.data.title)
        out.push(
          diag(
            r.sourcePath,
            undefined,
            undefined,
            'payload-title',
            'error',
            'Eligible post payload missing title',
            'Map title.',
          ),
        );
      if (!Array.isArray(p?.data?.content))
        out.push(
          diag(
            r.sourcePath,
            undefined,
            undefined,
            'payload-content',
            'error',
            'Eligible post payload missing content array',
            'Map content.',
          ),
        );
      if ((p as any).translationOf)
        out.push(
          diag(
            r.sourcePath,
            undefined,
            undefined,
            'translationOf',
            'error',
            'translationOf must not be auto-set',
            'Remove translationOf.',
          ),
        );
    }
    if (r.eligibility === 'eligible' && r.contentType === 'author') {
      const p = r.payload as EmDashBylineCreatePayload;
      if (!p?.slug || !p?.displayName)
        out.push(
          diag(
            r.sourcePath,
            undefined,
            undefined,
            'payload-byline',
            'error',
            'Eligible byline payload missing slug/displayName',
            'Map required fields.',
          ),
        );
    }
    if (r.eligibility === 'excluded' && r.reason === 'blocked-or-invalid-in-stage-3a') {
      // good
    }
  }
  return out;
}
