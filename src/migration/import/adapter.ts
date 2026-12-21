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
import {
  buildBylineResolution,
  type ImportPlanDiagnosticImpact,
  type PostBylineReference,
} from './byline.js';
import type { MediaImportPlanImpact, MediaInventory, MediaInventoryEntry } from '../media.js';
import type { TaxonomyResolutionResult } from '../taxonomy.js';
import type { AdjudicationValidation } from './byline-adjudication.js';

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
  mediaInventory?: MediaInventory;
  taxonomy?: TaxonomyResolutionResult;
  bylineAdjudications?: AdjudicationValidation[];
}): {
  plan: ImportPlan;
  report: ImportReport;
  byline: ReturnType<typeof buildBylineResolution>;
  mediaImpact: MediaImportPlanImpact | null;
} {
  const diagnostics: Diagnostic[] = [];
  const records: PlannedRecord[] = [];
  const postsById = new Map(input.posts.map((p) => [p.sourceId, p]));
  const authorsById = new Map(input.authors.map((a) => [a.sourceId, a]));
  const byline = buildBylineResolution({
    posts: input.posts,
    authors: input.authors,
    adjudications: input.bylineAdjudications,
  });
  const bylineRefByPostId = new Map(byline.report.postReferences.map((r) => [r.sourceId, r]));
  const mediaByRef = new Map<string, MediaInventoryEntry>();
  for (const entry of input.mediaInventory?.entries ?? []) {
    mediaByRef.set(`${entry.sourcePath}|${entry.field}|${entry.value}`, entry);
  }
  const mediaFor = (sourcePath: string, field: string, value?: string) =>
    value === undefined ? undefined : mediaByRef.get(`${sourcePath}|${field}|${value}`);
  const taxonomyByKey = input.taxonomy?.bySourceKey;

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
      records.push(
        adaptPost(
          post,
          entry.sourceHash,
          idempotency,
          diagnostics,
          bylineRefByPostId.get(post.sourceId),
          mediaFor,
          taxonomyByKey,
        ),
      );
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
      records.push(adaptAuthor(author, entry.sourceHash, idempotency, diagnostics, mediaFor));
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
  diagnostics.push(...assertPayloadInvariants(plan));

  const reportDiagnostics: Diagnostic[] = [];
  const seenDiag = new Set<string>();
  for (const d of [...diagnostics, ...records.flatMap((r) => r.unresolved)]) {
    const k = JSON.stringify([
      d.sourcePath,
      d.locale,
      d.slug,
      d.construct,
      d.severity,
      d.reason,
      d.remediation,
    ]);
    if (seenDiag.has(k)) continue;
    seenDiag.add(k);
    reportDiagnostics.push(d);
  }
  reportDiagnostics.sort((a, b) =>
    (a.sourcePath + a.construct + a.reason + a.severity).localeCompare(
      b.sourcePath + b.construct + b.reason + b.severity,
    ),
  );

  const eligible = records.filter((r) => r.eligibility === 'eligible');
  const eligibleWithUnresolved = eligible.filter((r) => r.unresolved.length > 0).length;
  const report: ImportReport = {
    totals: {
      discovered: records.length,
      eligible: eligible.length,
      eligibleWithUnresolved,
      eligibleReady: eligible.length - eligibleWithUnresolved,
      excluded: records.filter((r) => r.eligibility === 'excluded').length,
      unsupported: records.filter((r) => r.eligibility === 'unsupported').length,
      postsEligible: eligible.filter((r) => r.contentType === 'post').length,
      authorsEligible: eligible.filter((r) => r.contentType === 'author').length,
      blockedBySource: input.manifest.entries.filter(
        (e) => e.validationStatus === 'invalid' || e.conversionStatus === 'blocked',
      ).length,
      unresolvedFields: records.reduce((n, r) => n + r.unresolved.length, 0),
      translationCandidatesUnverified: input.reportTranslationCandidatesCount,
    },
    diagnostics: reportDiagnostics,
    records: records.map((r) => {
      const hasUnresolved = r.unresolved.length > 0;
      const requiresExternalResolution = r.unresolved.some((d) =>
        [
          'authorRef',
          'heroImage',
          'heroImageAlt',
          'taxonomy-category',
          'taxonomy-tag',
          'byline-avatar-media',
          'slug-mapping',
          'translation-candidates-unverified',
        ].includes(d.construct),
      );
      return {
        sourcePath: r.sourcePath,
        sourceId: r.sourceId,
        contentType: r.contentType,
        eligibility: r.eligibility,
        hasUnresolved,
        requiresExternalResolution,
        importReady: false, // offline plan only; write mode requires verified remote resolution
        reason: r.reason,
        idempotencyKey: r.idempotency.key,
      };
    }),
  };

  const bylineImpact = buildBylineImpact(input.posts, records, byline.report.postReferences);
  byline.report.importPlanImpact = bylineImpact;
  const mediaImpact = buildMediaImpact(records, input.mediaInventory);

  return { plan, report, byline, mediaImpact };
}

const AUTHOR_DIAGNOSTIC_CONSTRUCTS = new Set([
  'authorRef',
  'authorImage',
  'authorURL',
  'avatar',
  'bodyMarkdown',
  'isGuest',
  'role',
  'social',
  'byline-slug',
]);

function buildBylineImpact(
  posts: NormalizedPost[],
  records: PlannedRecord[],
  references: PostBylineReference[],
): ImportPlanDiagnosticImpact {
  const postById = new Map(posts.map((p) => [p.sourceId, p]));
  const refById = new Map(references.map((r) => [r.sourceId, r]));
  let removed = 0;
  for (const record of records) {
    if (record.contentType !== 'post' || record.eligibility !== 'eligible') continue;
    const post = postById.get(record.sourceId);
    const ref = refById.get(record.sourceId);
    if (post?.authorRef && ref?.importResolvable) removed += 1;
  }
  const afterTotal = records.reduce((n, r) => n + r.unresolved.length, 0);
  const afterAuthor = records.reduce(
    (n, r) => n + r.unresolved.filter((d) => AUTHOR_DIAGNOSTIC_CONSTRUCTS.has(d.construct)).length,
    0,
  );
  const eligibleBeforeReady = records.filter((r) => {
    if (r.eligibility !== 'eligible') return false;
    const ref = refById.get(r.sourceId);
    const post = postById.get(r.sourceId);
    const removedHere = post?.authorRef && ref?.importResolvable ? 1 : 0;
    return r.unresolved.length - removedHere === 0;
  }).length;
  const authorRefReferences = references.length;
  return {
    authorRefReferences,
    authorRefDiagnosticsBefore: authorRefReferences,
    authorRefDiagnosticsAfter: authorRefReferences - removed,
    authorRefDiagnosticsResolved: removed,
    authorDiagnosticsBefore: afterAuthor + removed,
    authorDiagnosticsAfter: afterAuthor,
    totalUnresolvedDiagnosticsBefore: afterTotal + removed,
    totalUnresolvedDiagnosticsAfter: afterTotal,
    eligibleReadyBefore: eligibleBeforeReady,
    eligibleReadyAfter: records.filter(
      (r) => r.eligibility === 'eligible' && r.unresolved.length === 0,
    ).length,
    importReadyAfter: 0,
  };
}

const MEDIA_DIAGNOSTIC_CONSTRUCTS = new Set([
  'heroImage',
  'heroImageAlt',
  'authorImage',
  'avatar',
  'byline-avatar-media',
]);

function buildMediaImpact(
  records: PlannedRecord[],
  inventory?: MediaInventory,
): MediaImportPlanImpact | null {
  if (!inventory) return null;
  const mediaDiagnostics = records.reduce(
    (n, r) => n + r.unresolved.filter((d) => MEDIA_DIAGNOSTIC_CONSTRUCTS.has(d.construct)).length,
    0,
  );
  const totalUnresolved = records.reduce((n, r) => n + r.unresolved.length, 0);
  const eligibleReady = records.filter(
    (r) => r.eligibility === 'eligible' && r.unresolved.length === 0,
  ).length;
  // Inventory evidence enriches diagnostics but cannot assign media IDs offline.
  return {
    mediaReferences: inventory.totals.totalReferences,
    mediaDiagnosticsBefore: mediaDiagnostics,
    mediaDiagnosticsAfter: mediaDiagnostics,
    mediaDiagnosticsResolved: 0,
    totalUnresolvedDiagnosticsBefore: totalUnresolved,
    totalUnresolvedDiagnosticsAfter: totalUnresolved,
    eligibleReadyBefore: eligibleReady,
    eligibleReadyAfter: eligibleReady,
    uploadReady: inventory.totals.uploadReady,
    requiresControlledRetrieval: inventory.totals.requiresControlledRetrieval,
    importReadyAfter: 0,
  };
}

function mediaEvidence(entry?: MediaInventoryEntry): string {
  if (!entry) return '';
  return ` Inventory: classification=${entry.classification}; sha256=${entry.sha256 ?? 'n/a'}; r2Key=${entry.proposedR2Key ?? 'none'}; uploadReady=${entry.uploadReady}; emdashMediaId=unassigned.`;
}

function adaptPost(
  post: NormalizedPost,
  sourceHash: string,
  idempotency: PlannedRecord['idempotency'],
  diagnostics: Diagnostic[],
  bylineRef?: PostBylineReference,
  mediaFor?: (sourcePath: string, field: string, value?: string) => MediaInventoryEntry | undefined,
  taxonomyByKey?: Map<string, import('../taxonomy.js').TaxonomyMapping>,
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
  if (post.authorRef && bylineRef?.importResolvable) {
    // Byline identity resolved offline to one conflict-free source profile.
    // EmDash contentCreateBody.bylines still needs remote bylineId at write mode.
  } else if (post.authorRef) {
    const detail = bylineRef
      ? `status=${bylineRef.resolutionStatus}; candidates=${bylineRef.candidateSourceIds.join(', ') || 'none'}${
          bylineRef.conflicts.length
            ? `; conflicts=${bylineRef.conflicts.map((c) => `${c.kind}: ${c.detail}`).join(' | ')}`
            : ''
        }`
      : 'no byline resolution record';
    unresolved.push(
      diag(
        post.sourcePath,
        post.locale,
        post.slug,
        'authorRef',
        'warning',
        `Author reference "${post.authorRef}" not resolved to a byline profile (${detail}).`,
        'Resolve ambiguity/conflict or add verified author mapping; do not guess.',
      ),
    );
  }
  if (post.heroImage)
    unresolved.push(
      diag(
        post.sourcePath,
        post.locale,
        post.slug,
        'heroImage',
        'warning',
        `heroImage \"${post.heroImage}\" preserved as media reference; not uploaded/mapped to EmDash media ID.${mediaEvidence(mediaFor?.(post.sourcePath, 'heroImage', post.heroImage))}`,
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
          `Field \"${f}\" preserved but no verified EmDash posts-field mapping in default schema.${
            f === 'authorImage'
              ? mediaEvidence(mediaFor?.(post.sourcePath, 'authorImage', String(v)))
              : ''
          }`,
          'Map via custom field/byline/seo only after schema verification.',
        ),
      );
  }

  const seo: NonNullable<EmDashPostCreatePayload['seo']> = {};
  if (post.description) seo.description = post.description;
  if (post.seo?.canonicalURL) seo.canonical = post.seo.canonicalURL;
  if (post.seo?.robots && /noindex/i.test(post.seo.robots)) seo.noIndex = true;
  // seo.image intentionally not mapped from local path

  // Slug mapping: source slug is locale-prefixed route path (e.g. en/blog/foo).
  // EmDash content has separate locale field and collection path; sending full path would duplicate locale/prefix.
  // Use leaf slug as destination slug; preserve original full slug and route mapping.
  const sourceSlugFull = post.slug;
  const leafSlug = sourceSlugFull.split('/').pop() || sourceSlugFull;
  unresolved.push(
    diag(
      post.sourcePath,
      post.locale,
      post.slug,
      'slug-mapping',
      'warning',
      `Source slug "${sourceSlugFull}" mapped to EmDash leaf slug "${leafSlug}"; locale kept separate. Verify against target EmDash routing.`,
      'Confirm destination slug/locale/route strategy before write mode.',
    ),
  );

  // Taxonomy mapping: EmDash expects termSlug values resolved in locale.
  // Stage 3D-4 provides deterministic proposed slug mappings with collision detection.
  // Only resolved mappings are emitted as term slugs; unresolved remain diagnostics.
  const resolvedTaxonomies: Record<string, string[]> = {};
  const taxonomyMappingEvidence: Record<string, unknown> = {};
  for (const [taxonomyType, values] of [
    ['category', post.categories] as const,
    ['tag', post.tags] as const,
  ]) {
    if (values.length === 0) continue;
    const resolvedSlugs: string[] = [];
    const unresolvedLabels: Array<{ label: string; reason: string }> = [];
    const evidence: Array<Record<string, unknown>> = [];
    for (const label of values) {
      const key = `${taxonomyType}|${post.locale}|${label.normalize('NFC')}`;
      const mapping = taxonomyByKey?.get(key);
      if (mapping?.status === 'resolved') {
        resolvedSlugs.push(mapping.proposedSlug);
        evidence.push({
          label,
          status: mapping.status,
          proposedSlug: mapping.proposedSlug,
          sourceIdentity: mapping.sourceIdentity,
          remoteTermId: null,
          remoteRecordVerified: false,
        });
      } else {
        const reason = mapping?.unresolvedReasons.join('; ') || 'no verified taxonomy mapping';
        unresolvedLabels.push({ label, reason });
        evidence.push({
          label,
          status: mapping?.status ?? 'unresolved-missing-mapping',
          proposedSlug: mapping?.proposedSlug ?? null,
          sourceIdentity: mapping?.sourceIdentity ?? null,
          remoteTermId: null,
          remoteRecordVerified: false,
          reason,
        });
      }
    }
    taxonomyMappingEvidence[taxonomyType] = evidence;
    if (resolvedSlugs.length > 0 && unresolvedLabels.length === 0) {
      // Deterministic, de-duped by slug while preserving first-seen order.
      const seenSlug = new Set<string>();
      resolvedTaxonomies[taxonomyType] = resolvedSlugs.filter((s) =>
        seenSlug.has(s) ? false : (seenSlug.add(s), true),
      );
    } else if (unresolvedLabels.length > 0) {
      const construct = taxonomyType === 'category' ? 'taxonomy-category' : 'taxonomy-tag';
      unresolved.push(
        diag(
          post.sourcePath,
          post.locale,
          post.slug,
          construct,
          'warning',
          `${taxonomyType === 'category' ? 'Categories' : 'Tags'} not fully resolved for import (EmDash expects termSlugs in locale; no remote term IDs assigned): ${unresolvedLabels
            .map((u) => `${JSON.stringify(u.label)} (${u.reason})`)
            .join(', ')}`,
          'Resolve/create taxonomy terms in EmDash and verify term IDs/slugs before write mode; do not guess.',
        ),
      );
      // Preserve any resolved slugs as evidence only; do not emit partial payload mapping.
      if (resolvedSlugs.length > 0) {
        taxonomyMappingEvidence[`${taxonomyType}ResolvedSlugsNotEmitted`] = [
          ...new Set(resolvedSlugs),
        ];
      }
    }
  }

  if (post.pubDate) {
    unresolved.push(
      diag(
        post.sourcePath,
        post.locale,
        post.slug,
        'pubDate-mapping',
        'warning',
        `Source pubDate mapped to publishedAt only; createdAt not set (no evidence pubDate == createdAt).`,
        'Verify date semantics before write mode; set createdAt only with verified source.',
      ),
    );
  }

  const payload: EmDashPostCreatePayload = {
    data: {
      title: post.title,
      content: post.verifiedPortableText,
      excerpt: post.description ?? '',
      // featured_image omitted: no verified media ID mapping
    },
    slug: leafSlug,
    status: 'draft',
    locale: post.locale,
    ...(Object.keys(seo).length ? { seo } : {}),
    ...(Object.keys(resolvedTaxonomies).length > 0 ? { taxonomies: resolvedTaxonomies } : {}),
    ...(post.pubDate ? { publishedAt: post.pubDate } : {}),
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
      sourceSlugFull: sourceSlugFull,
      destinationSlugLeaf: leafSlug,
      sourcePublicRouteHint: `/${sourceSlugFull}`,
      authorRef: post.authorRef,
      ...(bylineRef
        ? {
            bylineResolution: {
              status: bylineRef.resolutionStatus,
              importResolvable: bylineRef.importResolvable,
              resolvedSourceIdentity: bylineRef.resolvedSourceIdentity,
              resolvedSourceId: bylineRef.resolvedSourceId,
              destinationBylineSlug: bylineRef.destinationBylineSlug,
              candidateSourceIds: bylineRef.candidateSourceIds,
              conflicts: bylineRef.conflicts.map((c) => ({
                kind: c.kind,
                field: c.field,
                value: c.value,
                detail: c.detail,
              })),
            },
          }
        : {}),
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
      pubDate: post.pubDate,
      editDate: post.editDate,
      categoriesSource: post.categories,
      tagsSource: post.tags,
      taxonomyMappingEvidence,
    },
  };
}

function adaptAuthor(
  author: NormalizedAuthor,
  sourceHash: string,
  idempotency: PlannedRecord['idempotency'],
  diagnostics: Diagnostic[],
  mediaFor?: (sourcePath: string, field: string, value?: string) => MediaInventoryEntry | undefined,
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
        'Avatar preserved but no media upload/byline avatarMediaId mapping performed.' +
          mediaEvidence(mediaFor?.(author.sourcePath, 'avatar', author.avatar)),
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

  const BYLINE_SLUG = /^[a-z][a-z0-9-]*$/;
  const slugValid = BYLINE_SLUG.test(author.slug);
  if (!slugValid) {
    unresolved.push(
      diag(
        author.sourcePath,
        author.locale,
        author.slug,
        'byline-slug',
        'error',
        `Author slug "${author.slug}" does not match EmDash byline slug pattern ^[a-z][a-z0-9-]*$`,
        'Normalize slug to EmDash-safe byline slug before import.',
      ),
    );
  }

  unresolved.push(
    diag(
      author.sourcePath,
      author.locale,
      author.slug,
      'isGuest',
      'warning',
      'Author guest status unknown; isGuest omitted (not set to true/false without verified source data).',
      'Set isGuest explicitly only when source/curation confirms guest status.',
    ),
  );

  const payload: EmDashBylineCreatePayload = {
    slug: author.slug,
    displayName: author.name,
    bio: author.bio,
    // isGuest omitted: source has no verified guest-status field
    ...(author.locale ? { locale: author.locale } : {}),
  };

  diagnostics.push(...unresolved.filter((d) => d.severity === 'error'));
  const hasIntermediate =
    author.bioIntermediateNodes.length > 0 || author.bodyIntermediateNodes.length > 0;
  const excluded = hasIntermediate || !slugValid;
  return {
    sourceId: author.sourceId,
    sourcePath: author.sourcePath,
    contentType: 'author',
    eligibility: excluded ? 'excluded' : 'eligible',
    reason: !slugValid
      ? 'invalid-byline-slug'
      : hasIntermediate
        ? 'has-intermediate-nodes'
        : undefined,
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
      isGuest: undefined, // unknown; not asserted without verified source data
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
    eligibility: 'excluded',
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
  const seenSource = new Set<string>();
  const BYLINE_SLUG = /^[a-z][a-z0-9-]*$/;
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
    if (seenSource.has(r.sourceId))
      out.push(
        diag(
          r.sourcePath,
          undefined,
          undefined,
          'duplicate-source-id',
          'error',
          `Duplicate sourceId ${r.sourceId}`,
          'Fix source identity.',
        ),
      );
    seenSource.add(r.sourceId);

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
      else {
        for (const [i, block] of (p.data.content as any[]).entries()) {
          if (!block || typeof block !== 'object')
            out.push(
              diag(
                r.sourcePath,
                p.locale,
                p.slug ?? undefined,
                'payload-pt-block',
                'error',
                `Content block ${i} is not object`,
                'Fix PT mapping.',
              ),
            );
          else {
            if (typeof block._type !== 'string' || !block._type)
              out.push(
                diag(
                  r.sourcePath,
                  p.locale,
                  p.slug ?? undefined,
                  'payload-pt-block',
                  'error',
                  `Content block ${i} missing _type`,
                  'Fix PT mapping.',
                ),
              );
            if (typeof block._key !== 'string' || !block._key)
              out.push(
                diag(
                  r.sourcePath,
                  p.locale,
                  p.slug ?? undefined,
                  'payload-pt-block',
                  'error',
                  `Content block ${i} missing _key`,
                  'Fix PT mapping.',
                ),
              );
          }
        }
      }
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
      if (!p?.locale || !['en', 'es', 'ja'].includes(p.locale))
        out.push(
          diag(
            r.sourcePath,
            p?.locale,
            p?.slug ?? undefined,
            'locale',
            'error',
            `Missing/unsupported locale value "${String(p?.locale)}"`,
            'Map to supported locale.',
          ),
        );
      if (p?.slug && /\//.test(p.slug))
        out.push(
          diag(
            r.sourcePath,
            p.locale,
            p.slug,
            'slug-format',
            'warning',
            `Destination slug contains '/' (source route path may have leaked): ${p.slug}`,
            'Use leaf content slug; keep locale separate.',
          ),
        );
      if (p?.data && (p.data as any).featured_image)
        out.push(
          diag(
            r.sourcePath,
            p.locale,
            p.slug ?? undefined,
            'featured-image-unverified',
            'error',
            'featured_image mapped without verified media ID/upload',
            'Remove until media mapping verified.',
          ),
        );
      if (p?.seo) {
        if (p.seo.description != null && typeof p.seo.description !== 'string')
          out.push(
            diag(
              r.sourcePath,
              p.locale,
              p.slug ?? undefined,
              'seo-description',
              'error',
              'seo.description must be string',
              'Fix mapping.',
            ),
          );
        if (p.seo.canonical != null && typeof p.seo.canonical !== 'string')
          out.push(
            diag(
              r.sourcePath,
              p.locale,
              p.slug ?? undefined,
              'seo-canonical',
              'error',
              'seo.canonical must be string',
              'Fix mapping.',
            ),
          );
        if (p.seo.noIndex != null && typeof p.seo.noIndex !== 'boolean')
          out.push(
            diag(
              r.sourcePath,
              p.locale,
              p.slug ?? undefined,
              'seo-noIndex',
              'error',
              'seo.noIndex must be boolean',
              'Fix mapping.',
            ),
          );
      }
      for (const df of ['publishedAt', 'createdAt'] as const) {
        const v = (p as any)[df];
        if (v != null && (typeof v !== 'string' || Number.isNaN(Date.parse(v))))
          out.push(
            diag(
              r.sourcePath,
              p.locale,
              p.slug ?? undefined,
              df,
              'error',
              `${df} is not valid ISO date string`,
              'Normalize date.',
            ),
          );
      }
      const allowed = new Set([
        'data',
        'slug',
        'status',
        'locale',
        'seo',
        'taxonomies',
        'publishedAt',
        'createdAt',
        'bylines',
        'references',
        'translationOf',
        'migrateBlocks',
        'replaceBlocks',
      ]);
      for (const k of Object.keys(p || {}))
        if (!allowed.has(k))
          out.push(
            diag(
              r.sourcePath,
              p?.locale,
              p?.slug ?? undefined,
              'unsupported-payload-prop',
              'error',
              `Unsupported payload property: ${k}`,
              'Remove or verify against EmDash schema.',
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
      if (p?.slug && !BYLINE_SLUG.test(p.slug))
        out.push(
          diag(
            r.sourcePath,
            undefined,
            p.slug,
            'byline-slug',
            'error',
            `Byline slug invalid for EmDash: ${p.slug}`,
            'Normalize slug.',
          ),
        );
      if (p?.locale && !['en', 'es', 'ja'].includes(p.locale))
        out.push(
          diag(
            r.sourcePath,
            p.locale,
            p.slug,
            'locale',
            'error',
            `Unsupported author locale "${p.locale}"`,
            'Map to supported locale.',
          ),
        );
      const allowed = new Set([
        'slug',
        'displayName',
        'bio',
        'avatarMediaId',
        'websiteUrl',
        'isGuest',
        'locale',
      ]);
      for (const k of Object.keys(p || {}))
        if (!allowed.has(k))
          out.push(
            diag(
              r.sourcePath,
              p?.locale,
              p?.slug,
              'unsupported-payload-prop',
              'error',
              `Unsupported byline payload property: ${k}`,
              'Remove or verify against EmDash schema.',
            ),
          );
    }
  }
  return out;
}
