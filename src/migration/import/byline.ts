import { stableStringify } from '../utils.js';
import type { Diagnostic, NormalizedAuthor, NormalizedPost } from '../types.js';
import type { EmDashBylineCreatePayload } from './types.js';
import type { AdjudicationValidation } from './byline-adjudication.js';

/**
 * EmDash 1.8.0 byline evidence (local package inspect):
 * - package/dist/entry-lock-BIH1AI48.mjs: bylineCreateBody schema
 *   {slug ^[a-z][a-z0-9-]*$, displayName, bio?, avatarMediaId?, websiteUrl?,
 *    userId?, isGuest?, locale?, translationOf?, customFields?}
 * - contentCreateBody.bylines?: [{bylineId, roleLabel?}] (remote ID required)
 * - package/src/bylines/index.ts: resolveBylineCredits performs strict per-locale
 *   credit lookup; bylines are not authentication users.
 * - package/dist/entry-lock-BIH1AI48.mjs: bylineSummary includes userId/isGuest;
 *   mapping must not infer either. No EmDash auth account creation in offline stage.
 */
export const BYLINE_SCHEMA_EVIDENCE = [
  'emdash@1.8.0 package/dist/entry-lock-BIH1AI48.mjs: bylineCreateBody {slug required /^[a-z][a-z0-9-]*$/, displayName required, bio?, avatarMediaId?, websiteUrl?, userId?, isGuest?, locale?, translationOf?, customFields?}.',
  'emdash@1.8.0 package/dist/entry-lock-BIH1AI48.mjs: bylineSummary {id, slug, displayName, bio, avatarMediaId, websiteUrl, userId, isGuest, locale, translationGroup, customFields?}.',
  'emdash@1.8.0 package/dist/entry-lock-BIH1AI48.mjs: contentCreateBody.bylines?: [{bylineId: string(min 1), roleLabel?}]; contentUpdateBody also has optional authorId/byline credit fields.',
  'emdash@1.8.0 package/src/bylines/index.ts: resolveBylineCredits buckets entries by locale and joins credits strictly per locale; bylines are editorial credit records, not auth users.',
  'Source model: src/content.config.ts authors collection {name, bio, avatar?, role?, social?, sameAs?}; no slug/locale/userId/isGuest fields. src/services/BlogService.ts getAuthorDetails resolves by slugifyTag(name), author id (file slug), or exact name.',
];

export const BYLINE_SLUG_PATTERN = /^[a-z][a-z0-9-]*$/;

export type BylineResolutionStatus = 'resolved' | 'unreferenced' | 'ambiguous' | 'invalid';
export type PostReferenceStatus = 'resolved' | 'conflict' | 'ambiguous' | 'missing';

export interface BylineConflict {
  kind:
    | 'author-url-slug-mismatch'
    | 'duplicate-display-name'
    | 'duplicate-destination-slug'
    | 'duplicate-source-identity'
    | 'locale-mismatch';
  sourcePath: string;
  field: string;
  value: string | null;
  detail: string;
  relatedSourcePaths?: string[];
}

export interface BylineUnresolvedField {
  field: string;
  reason: string;
  severity: 'warning' | 'error';
}

export interface ReferencingPost {
  sourceId: string;
  sourcePath: string;
  locale: string;
  slug: string;
  authorRef: string;
}

export interface BylineMappingEntry {
  sourceIdentity: string;
  sourceId: string;
  sourcePath: string;
  sourceSlug: string;
  sourceDisplayName: string;
  sourceLocale: string | null;
  destination: {
    kind: 'byline-profile';
    collection: 'bylines';
    slug: string | null;
    displayName: string | null;
    /** Verified source->destination field mappings actually populated. */
    fields: Record<string, { destination: string; value: unknown }>;
    /** Offline planned bylineCreateBody payload; no remote ID. */
    payload: EmDashBylineCreatePayload | null;
  };
  referencingPosts: ReferencingPost[];
  resolutionStatus: BylineResolutionStatus;
  orphaned: boolean;
  evidence: string[];
  conflicts: BylineConflict[];
  unsupportedMetadata: Array<{ field: string; value: unknown; reason: string }>;
  unresolvedFields: BylineUnresolvedField[];
}

export interface PostBylineReference {
  sourceId: string;
  sourcePath: string;
  locale: string;
  slug: string;
  authorRef: string;
  authorURL?: string;
  resolutionStatus: PostReferenceStatus;
  /** True only when status is resolved and no blocking metadata conflict exists. */
  importResolvable: boolean;
  resolvedSourceIdentity: string | null;
  resolvedSourceId: string | null;
  destinationBylineSlug: string | null;
  candidateSourceIds: string[];
  evidence: string[];
  conflicts: BylineConflict[];
}

export interface BylineMappingManifest {
  version: 1;
  generatedAt: 'deterministic';
  stage: '3d2-byline-resolution';
  emdashVersion: '1.8.0';
  entries: BylineMappingEntry[];
  postReferences: PostBylineReference[];
  postsWithoutAuthorRef: Array<{
    sourceId: string;
    sourcePath: string;
    locale: string;
    slug: string;
  }>;
}

export interface ImportPlanDiagnosticImpact {
  authorRefReferences: number;
  authorRefDiagnosticsBefore: number;
  authorRefDiagnosticsAfter: number;
  authorRefDiagnosticsResolved: number;
  authorDiagnosticsBefore: number;
  authorDiagnosticsAfter: number;
  totalUnresolvedDiagnosticsBefore: number;
  totalUnresolvedDiagnosticsAfter: number;
  eligibleReadyBefore: number;
  eligibleReadyAfter: number;
  importReadyAfter: number;
}

export interface BylineResolutionReport {
  version: 1;
  generatedAt: 'deterministic';
  stage: '3d2-byline-resolution';
  emdashVersion: '1.8.0';
  schemaEvidence: string[];
  totals: {
    authorProfiles: number;
    postAuthorReferences: number;
    resolvedReferences: number;
    conflictedReferences: number;
    ambiguousReferences: number;
    missingReferences: number;
    postsWithoutAuthorRef: number;
    unresolvedReferences: number;
    orphanedAuthorProfiles: number;
    referencedAuthorProfiles: number;
    duplicateSourceIdentities: number;
    duplicateDestinationSlugs: number;
    duplicateDisplayNames: number;
    conflictingMetadata: number;
    profilesMapped: number;
    adjudicationsTotal: number;
    adjudicationsPending: number;
    adjudicationsApprovedApplied: number;
    adjudicationsRejected: number;
    adjudicationsInvalid: number;
  };
  diagnostics: Diagnostic[];
  conflicts: BylineConflict[];
  orphanedProfiles: Array<{
    sourceIdentity: string;
    sourceId: string;
    sourcePath: string;
    sourceSlug: string;
    displayName: string;
  }>;
  duplicateSourceIdentities: Array<{ key: string; sourcePaths: string[]; sourceIds: string[] }>;
  duplicateDestinationSlugs: Array<{ key: string; sourcePaths: string[]; sourceIds: string[] }>;
  duplicateDisplayNames: Array<{ key: string; sourcePaths: string[]; sourceIds: string[] }>;
  postReferences: PostBylineReference[];
  postsWithoutAuthorRef: BylineMappingManifest['postsWithoutAuthorRef'];
  adjudications: AdjudicationValidation[];
  /** Filled by import-plan integration; separate before/after diagnostics. */
  importPlanImpact: ImportPlanDiagnosticImpact | null;
}

export interface BylineResolutionResult {
  manifest: BylineMappingManifest;
  report: BylineResolutionReport;
}

/** Mirrors src/i18n/utils.ts slugifyTag (existing content model identity rule). */
export function slugifyAuthorName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
    .trim();
}

function normName(value: string): string {
  return value.normalize('NFC').trim().toLowerCase();
}

function authorIdentityKey(author: NormalizedAuthor): string {
  return `author|${author.locale ?? 'n/a'}|${author.slug}`;
}

export function buildBylineResolution(input: {
  posts: NormalizedPost[];
  authors: NormalizedAuthor[];
  adjudications?: AdjudicationValidation[];
}): BylineResolutionResult {
  const authors = [...input.authors].sort((a, b) =>
    (a.sourcePath + a.sourceId).localeCompare(b.sourcePath + b.sourceId),
  );
  const posts = [...input.posts].sort((a, b) =>
    (a.sourcePath + a.sourceId).localeCompare(b.sourcePath + b.sourceId),
  );

  const diagnostics: Diagnostic[] = [];
  const conflicts: BylineConflict[] = [];

  // --- duplicate source identities (same normalized sourceId) ---
  const bySourceId = new Map<string, NormalizedAuthor[]>();
  for (const a of authors) {
    const arr = bySourceId.get(a.sourceId) || [];
    arr.push(a);
    bySourceId.set(a.sourceId, arr);
  }
  const duplicateSourceIdentities = [...bySourceId.entries()]
    .filter(([, arr]) => arr.length > 1)
    .map(([key, arr]) => ({
      key,
      sourcePaths: arr.map((a) => a.sourcePath).sort(),
      sourceIds: arr.map((a) => a.sourceId).sort(),
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
  for (const dup of duplicateSourceIdentities) {
    diagnostics.push({
      sourcePath: dup.sourcePaths[0],
      construct: 'byline-duplicate-source-identity',
      severity: 'error',
      reason: `Duplicate source author identity "${dup.key}" in ${dup.sourcePaths.join(', ')}`,
      remediation: 'Resolve duplicate author source files before import.',
    });
    for (const p of dup.sourcePaths) {
      conflicts.push({
        kind: 'duplicate-source-identity',
        sourcePath: p,
        field: 'sourceId',
        value: dup.key,
        detail: `Duplicate source author identity across files: ${dup.sourcePaths.join(', ')}`,
        relatedSourcePaths: dup.sourcePaths,
      });
    }
  }

  // --- duplicate display names ---
  const byName = new Map<string, NormalizedAuthor[]>();
  for (const a of authors) {
    const k = normName(a.name);
    const arr = byName.get(k) || [];
    arr.push(a);
    byName.set(k, arr);
  }
  const duplicateDisplayNames = [...byName.entries()]
    .filter(([k, arr]) => k.length > 0 && arr.length > 1)
    .map(([key, arr]) => ({
      key,
      sourcePaths: arr.map((a) => a.sourcePath).sort(),
      sourceIds: arr.map((a) => a.sourceId).sort(),
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
  for (const dup of duplicateDisplayNames) {
    diagnostics.push({
      sourcePath: dup.sourcePaths[0],
      construct: 'byline-duplicate-display-name',
      severity: 'warning',
      reason: `Duplicate author display name "${dup.key}" in ${dup.sourcePaths.join(', ')}`,
      remediation: 'Disambiguate author references by explicit slug before import.',
    });
    for (const p of dup.sourcePaths) {
      conflicts.push({
        kind: 'duplicate-display-name',
        sourcePath: p,
        field: 'name',
        value: dup.key,
        detail: `Duplicate display name across profiles: ${dup.sourcePaths.join(', ')}`,
        relatedSourcePaths: dup.sourcePaths,
      });
    }
  }

  // --- duplicate destination byline slugs ---
  const byDestSlug = new Map<string, NormalizedAuthor[]>();
  for (const a of authors) {
    const arr = byDestSlug.get(a.slug) || [];
    arr.push(a);
    byDestSlug.set(a.slug, arr);
  }
  const duplicateDestinationSlugs = [...byDestSlug.entries()]
    .filter(([, arr]) => arr.length > 1)
    .map(([key, arr]) => ({
      key,
      sourcePaths: arr.map((a) => a.sourcePath).sort(),
      sourceIds: arr.map((a) => a.sourceId).sort(),
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
  for (const dup of duplicateDestinationSlugs) {
    diagnostics.push({
      sourcePath: dup.sourcePaths[0],
      construct: 'byline-duplicate-destination-slug',
      severity: 'error',
      reason: `Duplicate destination byline slug "${dup.key}" in ${dup.sourcePaths.join(', ')}`,
      remediation: 'Unique destination byline slugs required for deterministic mapping.',
    });
    for (const p of dup.sourcePaths) {
      conflicts.push({
        kind: 'duplicate-destination-slug',
        sourcePath: p,
        field: 'slug',
        value: dup.key,
        detail: `Duplicate destination byline slug across profiles: ${dup.sourcePaths.join(', ')}`,
        relatedSourcePaths: dup.sourcePaths,
      });
    }
  }

  // --- lookup indexes ---
  const bySlug = new Map<string, NormalizedAuthor[]>();
  const bySlugLower = new Map<string, NormalizedAuthor[]>();
  const bySluggedName = new Map<string, NormalizedAuthor[]>();
  for (const a of authors) {
    if (a.slug) {
      bySlug.set(a.slug, [...(bySlug.get(a.slug) || []), a]);
      const lk = a.slug.toLowerCase();
      bySlugLower.set(lk, [...(bySlugLower.get(lk) || []), a]);
    }
    const sn = slugifyAuthorName(a.name);
    if (sn) bySluggedName.set(sn, [...(bySluggedName.get(sn) || []), a]);
  }

  const isProfileUsable = (a: NormalizedAuthor): boolean =>
    BYLINE_SLUG_PATTERN.test(a.slug) &&
    !duplicateSourceIdentities.some((d) => d.sourceIds.includes(a.sourceId)) &&
    !duplicateDestinationSlugs.some((d) => d.key === a.slug);

  // --- resolve post author references ---
  const postReferences: PostBylineReference[] = [];
  const postsWithoutAuthorRef: BylineMappingManifest['postsWithoutAuthorRef'] = [];

  for (const post of posts) {
    if (!post.authorRef) {
      postsWithoutAuthorRef.push({
        sourceId: post.sourceId,
        sourcePath: post.sourcePath,
        locale: post.locale,
        slug: post.slug,
      });
      diagnostics.push({
        sourcePath: post.sourcePath,
        locale: post.locale,
        slug: post.slug,
        construct: 'byline-post-missing-author-ref',
        severity: 'warning',
        reason: 'Post has no author reference in source frontmatter.',
        remediation: 'Assign an editorially verified author reference.',
      });
      continue;
    }
    const ref = post.authorRef;
    const evidence: string[] = [];
    const refConflicts: BylineConflict[] = [];
    const candidates = new Map<string, NormalizedAuthor>();
    const addCandidates = (list: NormalizedAuthor[], note: (a: NormalizedAuthor) => string) => {
      for (const a of list) {
        if (candidates.has(a.sourceId)) continue;
        candidates.set(a.sourceId, a);
        evidence.push(note(a));
      }
    };

    // Identity hierarchy: use the first tier that yields candidates; never mix tiers.
    // Tier 1: explicit slug/identifier in post author field (exact, then case-insensitive).
    if (bySlug.has(ref)) {
      addCandidates(
        bySlug.get(ref)!,
        (a) => `authorRef "${ref}" exact match to author source slug "${a.slug}"`,
      );
    } else if (bySlugLower.has(ref.toLowerCase())) {
      addCandidates(
        bySlugLower.get(ref.toLowerCase())!,
        (a) => `authorRef "${ref}" case-insensitive match to author source slug "${a.slug}"`,
      );
    } else {
      // Tier 2: explicit author reference matching exact profile display name.
      const nameMatches = byName.get(normName(ref)) || [];
      if (nameMatches.length > 0) {
        addCandidates(
          nameMatches,
          (a) =>
            `post frontmatter author "${ref}" exact (case-insensitive NFC) match to profile displayName "${a.name}"`,
        );
      } else {
        // Tier 3: verified canonical content-model identifier (BlogService.getAuthorDetails:
        // slugifyTag(name) matches profile name or author id).
        const sluggedRef = slugifyAuthorName(ref);
        addCandidates(
          [...(bySluggedName.get(sluggedRef) || []), ...(bySlugLower.get(sluggedRef) || [])],
          (a) =>
            `existing content model rule BlogService.getAuthorDetails: slugify("${ref}") -> profile "${a.slug}"`,
        );
      }
    }

    // 4. authorURL corroboration/conflict only; it is not an identity source by itself.
    const urlSlug = extractAuthorUrlSlug(post.authorURL);

    // locale filter: profile with declared locale only matches posts in same locale
    const usable = [...candidates.values()].filter((a) => isProfileUsable(a));
    const localeCompatible: NormalizedAuthor[] = [];
    for (const a of usable) {
      if (a.locale && a.locale !== post.locale) {
        refConflicts.push({
          kind: 'locale-mismatch',
          sourcePath: post.sourcePath,
          field: 'author',
          value: ref,
          detail: `Profile "${a.slug}" declares locale "${a.locale}" but post locale is "${post.locale}"`,
        });
      } else {
        localeCompatible.push(a);
      }
    }

    let status: PostReferenceStatus;
    let resolved: NormalizedAuthor | null = null;
    if (localeCompatible.length === 1) {
      status = 'resolved';
      resolved = localeCompatible[0];
    } else if (localeCompatible.length > 1) {
      status = 'ambiguous';
    } else {
      status = 'missing';
    }

    // conflicts on resolved identity: metadata conflict blocks resolution
    if (resolved && urlSlug) {
      if (urlSlug === resolved.slug) {
        evidence.push(`authorURL slug "${urlSlug}" corroborates profile slug "${resolved.slug}"`);
      } else {
        const c: BylineConflict = {
          kind: 'author-url-slug-mismatch',
          sourcePath: post.sourcePath,
          field: 'authorURL',
          value: urlSlug,
          detail: `authorURL points to author slug "${urlSlug}" but author reference resolved to profile slug "${resolved.slug}" (profile for "${urlSlug}" ${bySlug.has(urlSlug) ? 'exists' : 'does not exist'}).`,
        };
        const adjudication = (input.adjudications ?? []).find(
          (v) =>
            v.applicable &&
            v.decision.conflictKind === 'author-url-slug-mismatch' &&
            v.decision.sourcePath === post.sourcePath &&
            v.decision.sourceId === post.sourceId &&
            v.normalizedTargetSourceId === resolved.sourceId,
        );
        if (adjudication) {
          evidence.push(`Original conflict preserved: ${c.detail}`);
          evidence.push(
            `Approved adjudication ${adjudication.decision.decisionId} by ${adjudication.decision.reviewer ?? 'unknown'}: ${adjudication.decision.rationale ?? 'no rationale'}`,
          );
          // Do not mark as conflict; explicit approved adjudication applies to this affected record only.
        } else {
          refConflicts.push(c);
          conflicts.push(c);
          status = 'conflict';
          const pending = (input.adjudications ?? []).find(
            (v) =>
              v.decision.conflictKind === 'author-url-slug-mismatch' &&
              v.decision.sourcePath === post.sourcePath &&
              v.decision.sourceId === post.sourceId,
          );
          if (pending && !pending.applicable) {
            evidence.push(
              `Adjudication ${pending.decision.decisionId} present but not applicable (status=${pending.decision.status}, valid=${pending.valid}).`,
            );
          }
        }
      }
    }
    for (const c of refConflicts) {
      if (c.kind === 'locale-mismatch') conflicts.push(c);
    }

    if (status === 'ambiguous') {
      diagnostics.push({
        sourcePath: post.sourcePath,
        locale: post.locale,
        slug: post.slug,
        construct: 'byline-reference-ambiguous',
        severity: 'warning',
        reason: `Author reference "${ref}" matches multiple profiles: ${localeCompatible
          .map((a) => a.sourceId)
          .sort()
          .join(', ')}. No identity chosen.`,
        remediation: 'Disambiguate with an explicit author slug/reference.',
      });
    } else if (status === 'missing') {
      diagnostics.push({
        sourcePath: post.sourcePath,
        locale: post.locale,
        slug: post.slug,
        construct: 'byline-reference-missing',
        severity: 'warning',
        reason: `Author reference "${ref}" matches no source author profile.`,
        remediation: 'Add matching author profile or explicit manual mapping; do not guess.',
      });
    } else if (status === 'conflict') {
      diagnostics.push({
        sourcePath: post.sourcePath,
        locale: post.locale,
        slug: post.slug,
        construct: 'byline-reference-conflict',
        severity: 'warning',
        reason: `Author reference "${ref}" matched profile "${resolved?.slug}" but conflicting metadata prevents resolution: ${refConflicts
          .filter((c) => c.kind === 'author-url-slug-mismatch')
          .map((c) => c.detail)
          .join(' ')}`,
        remediation: 'Reconcile post author metadata with the author profile before import.',
      });
    }
    for (const c of refConflicts.filter((x) => x.kind === 'author-url-slug-mismatch')) {
      diagnostics.push({
        sourcePath: post.sourcePath,
        locale: post.locale,
        slug: post.slug,
        construct: 'byline-author-url-conflict',
        severity: 'warning',
        reason: c.detail,
        remediation: 'Reconcile post authorURL with resolved author profile before import.',
      });
    }

    const importResolvable = status === 'resolved';
    postReferences.push({
      sourceId: post.sourceId,
      sourcePath: post.sourcePath,
      locale: post.locale,
      slug: post.slug,
      authorRef: ref,
      authorURL: post.authorURL,
      resolutionStatus: status,
      importResolvable,
      resolvedSourceIdentity: importResolvable && resolved ? authorIdentityKey(resolved) : null,
      resolvedSourceId: importResolvable && resolved ? resolved.sourceId : null,
      destinationBylineSlug: importResolvable && resolved ? resolved.slug : null,
      candidateSourceIds: [...candidates.values()].map((a) => a.sourceId).sort(),
      evidence,
      conflicts: refConflicts,
    });
  }

  // --- profile-level entries ---
  const entries: BylineMappingEntry[] = authors.map((author) => {
    const entryConflicts: BylineConflict[] = [];
    const entryUnresolved: BylineUnresolvedField[] = [];
    const evidence: string[] = [];
    const usable = isProfileUsable(author);

    const dupSource = duplicateSourceIdentities.find((d) => d.sourceIds.includes(author.sourceId));
    const dupSlug = duplicateDestinationSlugs.find((d) => d.key === author.slug);
    const dupName = duplicateDisplayNames.find((d) => d.key === normName(author.name));
    if (dupSource)
      entryConflicts.push({
        kind: 'duplicate-source-identity',
        sourcePath: author.sourcePath,
        field: 'sourceId',
        value: dupSource.key,
        detail: `Duplicate source author identity: ${dupSource.sourcePaths.join(', ')}`,
        relatedSourcePaths: dupSource.sourcePaths,
      });
    if (dupSlug)
      entryConflicts.push({
        kind: 'duplicate-destination-slug',
        sourcePath: author.sourcePath,
        field: 'slug',
        value: dupSlug.key,
        detail: `Duplicate destination byline slug: ${dupSlug.sourcePaths.join(', ')}`,
        relatedSourcePaths: dupSlug.sourcePaths,
      });
    if (dupName)
      entryConflicts.push({
        kind: 'duplicate-display-name',
        sourcePath: author.sourcePath,
        field: 'name',
        value: dupName.key,
        detail: `Duplicate display name: ${dupName.sourcePaths.join(', ')}`,
        relatedSourcePaths: dupName.sourcePaths,
      });

    for (const c of conflicts) {
      if (c.kind === 'author-url-slug-mismatch') {
        const ref = postReferences.find((r) => r.sourcePath === c.sourcePath);
        const related =
          ref &&
          (ref.resolvedSourceId === author.sourceId ||
            (ref.resolutionStatus === 'conflict' &&
              ref.candidateSourceIds.includes(author.sourceId)));
        if (related) entryConflicts.push(c);
      }
    }

    if (!BYLINE_SLUG_PATTERN.test(author.slug)) {
      entryUnresolved.push({
        field: 'slug',
        reason: `Author slug "${author.slug}" does not match EmDash byline pattern ^[a-z][a-z0-9-]*$`,
        severity: 'error',
      });
    } else {
      evidence.push('bylineCreateBody.slug verified against emdash@1.8.0 pattern');
    }
    evidence.push('bylineCreateBody.displayName copies author.name');
    evidence.push('bylineCreateBody.bio copies author.bio');
    if (author.locale)
      evidence.push(`bylineCreateBody.locale copies source author locale "${author.locale}"`);
    else
      entryUnresolved.push({
        field: 'locale',
        reason:
          'Source author profile has no locale; bylineCreateBody.locale omitted. EmDash byline credits resolve strictly per locale; destination byline locale must be confirmed at write mode.',
        severity: 'warning',
      });
    entryUnresolved.push({
      field: 'avatarMediaId',
      reason:
        'Source avatar URL/path preserved; no R2 upload or EmDash media ID mapping performed (offline).',
      severity: 'warning',
    });
    if (author.avatar)
      evidence.push('author.avatar preserved as media reference; avatarMediaId not invented');
    evidence.push(
      'bylineCreateBody.isGuest omitted (never inferred); bylineCreateBody.userId omitted (no auth account mapping); translationOf omitted (no auto-linking)',
    );

    const unsupportedMetadata: BylineMappingEntry['unsupportedMetadata'] = [];
    if (author.avatar)
      unsupportedMetadata.push({
        field: 'avatar',
        value: author.avatar,
        reason: 'No verified media ID mapping; preserved as source reference only.',
      });
    if (author.social && Object.keys(author.social).length > 0)
      unsupportedMetadata.push({
        field: 'social',
        value: author.social,
        reason:
          'No verified byline field mapping in bylineCreateBody (websiteUrl not auto-selected from social map).',
      });
    if (author.sameAs && author.sameAs.length > 0)
      unsupportedMetadata.push({
        field: 'sameAs',
        value: author.sameAs,
        reason: 'No verified byline field mapping.',
      });
    if (author.role)
      unsupportedMetadata.push({
        field: 'role',
        value: author.role,
        reason:
          'No verified byline field mapping; customFields not used without explicit decision.',
      });
    if (author.bodyMarkdown)
      unsupportedMetadata.push({
        field: 'bodyMarkdown',
        value: author.bodyMarkdown,
        reason: 'Author body has no verified byline create body mapping.',
      });
    if (author.unknownFrontmatter && Object.keys(author.unknownFrontmatter).length > 0)
      unsupportedMetadata.push({
        field: 'unknownFrontmatter',
        value: author.unknownFrontmatter,
        reason: 'Unknown author frontmatter preserved; no verified mapping.',
      });
    if (author.bioIntermediateNodes.length > 0 || author.bodyIntermediateNodes.length > 0)
      unsupportedMetadata.push({
        field: 'intermediateNodes',
        value: {
          bio: author.bioIntermediateNodes.length,
          body: author.bodyIntermediateNodes.length,
        },
        reason: 'Author intermediate nodes require schema resolution.',
      });

    const referencingPosts: ReferencingPost[] = postReferences
      .filter(
        (r) =>
          r.resolvedSourceId === author.sourceId ||
          (r.resolutionStatus === 'conflict' && r.candidateSourceIds.includes(author.sourceId)),
      )
      .map((r) => ({
        sourceId: r.sourceId,
        sourcePath: r.sourcePath,
        locale: r.locale,
        slug: r.slug,
        authorRef: r.authorRef,
      }));

    const payload: EmDashBylineCreatePayload | null = usable
      ? {
          slug: author.slug,
          displayName: author.name,
          bio: author.bio,
          ...(author.locale ? { locale: author.locale } : {}),
        }
      : null;

    const fields: BylineMappingEntry['destination']['fields'] = usable
      ? {
          slug: { destination: 'bylineCreateBody.slug', value: author.slug },
          displayName: { destination: 'bylineCreateBody.displayName', value: author.name },
          bio: { destination: 'bylineCreateBody.bio', value: author.bio },
          ...(author.locale
            ? { locale: { destination: 'bylineCreateBody.locale', value: author.locale } }
            : {}),
        }
      : {};

    const orphaned = referencingPosts.length === 0;
    let resolutionStatus: BylineResolutionStatus;
    if (!usable) resolutionStatus = 'invalid';
    else if (orphaned) resolutionStatus = 'unreferenced';
    else resolutionStatus = 'resolved';

    if (orphaned && usable) {
      diagnostics.push({
        sourcePath: author.sourcePath,
        slug: author.slug,
        construct: 'byline-orphaned-profile',
        severity: 'info',
        reason: `Author profile "${author.slug}" is referenced by no post.`,
        remediation: 'Keep profile or remove after manual confirmation.',
      });
    }
    if (!usable) {
      diagnostics.push({
        sourcePath: author.sourcePath,
        slug: author.slug,
        construct: 'byline-profile-invalid',
        severity: 'error',
        reason: `Author profile "${author.slug}" cannot be mapped deterministically (duplicate identity/slug or invalid slug).`,
        remediation: 'Resolve author identity conflicts before import.',
      });
    }

    return {
      sourceIdentity: authorIdentityKey(author),
      sourceId: author.sourceId,
      sourcePath: author.sourcePath,
      sourceSlug: author.slug,
      sourceDisplayName: author.name,
      sourceLocale: author.locale ?? null,
      destination: {
        kind: 'byline-profile' as const,
        collection: 'bylines' as const,
        slug: usable ? author.slug : null,
        displayName: usable ? author.name : null,
        fields,
        payload,
      },
      referencingPosts,
      resolutionStatus,
      orphaned,
      evidence,
      conflicts: entryConflicts,
      unsupportedMetadata,
      unresolvedFields: entryUnresolved,
    };
  });

  const manifest: BylineMappingManifest = {
    version: 1,
    generatedAt: 'deterministic',
    stage: '3d2-byline-resolution',
    emdashVersion: '1.8.0',
    entries,
    postReferences,
    postsWithoutAuthorRef,
  };

  const resolvedCount = postReferences.filter((r) => r.resolutionStatus === 'resolved').length;
  const conflictedCount = postReferences.filter((r) => r.resolutionStatus === 'conflict').length;
  const ambiguousCount = postReferences.filter((r) => r.resolutionStatus === 'ambiguous').length;
  const missingCount = postReferences.filter((r) => r.resolutionStatus === 'missing').length;
  const orphaned = entries.filter((e) => e.orphaned);
  const mapped = entries.filter((e) => e.destination.payload !== null);

  const adjudications = input.adjudications ?? [];
  for (const v of adjudications) diagnostics.push(...v.diagnostics);
  const report: BylineResolutionReport = {
    version: 1,
    generatedAt: 'deterministic',
    stage: '3d2-byline-resolution',
    emdashVersion: '1.8.0',
    schemaEvidence: BYLINE_SCHEMA_EVIDENCE,
    totals: {
      authorProfiles: entries.length,
      postAuthorReferences: postReferences.length,
      resolvedReferences: resolvedCount,
      conflictedReferences: conflictedCount,
      ambiguousReferences: ambiguousCount,
      missingReferences: missingCount,
      postsWithoutAuthorRef: postsWithoutAuthorRef.length,
      unresolvedReferences:
        conflictedCount + ambiguousCount + missingCount + postsWithoutAuthorRef.length,
      orphanedAuthorProfiles: orphaned.length,
      referencedAuthorProfiles: entries.filter((e) => e.referencingPosts.length > 0).length,
      duplicateSourceIdentities: duplicateSourceIdentities.length,
      duplicateDestinationSlugs: duplicateDestinationSlugs.length,
      duplicateDisplayNames: duplicateDisplayNames.length,
      conflictingMetadata: conflicts.length,
      profilesMapped: mapped.length,
      adjudicationsTotal: adjudications.length,
      adjudicationsPending: adjudications.filter((v) => v.decision.status === 'pending').length,
      adjudicationsApprovedApplied: adjudications.filter((v) => v.applicable).length,
      adjudicationsRejected: adjudications.filter((v) => v.decision.status === 'rejected').length,
      adjudicationsInvalid: adjudications.filter((v) => !v.valid).length,
    },
    diagnostics: diagnostics.sort((a, b) =>
      (a.sourcePath + a.construct + a.reason).localeCompare(b.sourcePath + b.construct + b.reason),
    ),
    conflicts: conflicts.sort((a, b) =>
      (a.sourcePath + a.kind + a.field).localeCompare(b.sourcePath + b.kind + b.field),
    ),
    orphanedProfiles: orphaned.map((o) => ({
      sourceIdentity: o.sourceIdentity,
      sourceId: o.sourceId,
      sourcePath: o.sourcePath,
      sourceSlug: o.sourceSlug,
      displayName: o.sourceDisplayName,
    })),
    duplicateSourceIdentities,
    duplicateDestinationSlugs,
    duplicateDisplayNames,
    postReferences,
    postsWithoutAuthorRef,
    adjudications,
    importPlanImpact: null,
  };

  return { manifest, report };
}

function extractAuthorUrlSlug(authorURL?: string): string | null {
  if (!authorURL) return null;
  let s = authorURL.trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    const parts = u.pathname.split('/').filter(Boolean);
    s = parts.length ? parts[parts.length - 1] : '';
  } catch {
    const parts = s.split('/').filter(Boolean);
    s = parts.length ? parts[parts.length - 1] : '';
  }
  return s ? s.trim() : null;
}

export function renderBylineResolutionReportMd(report: BylineResolutionReport): string {
  const lines: string[] = [];
  lines.push('# EmDash Stage 3D-2 Byline Resolution Report', '');
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(`- EmDash version (evidence): ${report.emdashVersion}`);
  lines.push(`- Stage: ${report.stage}`);
  lines.push('');
  lines.push('## Totals', '');
  const t = report.totals;
  lines.push(`- Author profiles discovered: ${t.authorProfiles}`);
  lines.push(`- Post author references discovered: ${t.postAuthorReferences}`);
  lines.push(`- Resolved references: ${t.resolvedReferences}`);
  lines.push(`- Conflicted references: ${t.conflictedReferences}`);
  lines.push(`- Ambiguous references: ${t.ambiguousReferences}`);
  lines.push(`- Missing references: ${t.missingReferences}`);
  lines.push(`- Posts without authorRef: ${t.postsWithoutAuthorRef}`);
  lines.push(`- Unresolved references total: ${t.unresolvedReferences}`);
  lines.push(`- Referenced author profiles: ${t.referencedAuthorProfiles}`);
  lines.push(`- Orphaned author profiles: ${t.orphanedAuthorProfiles}`);
  lines.push(`- Profiles mapped to byline payload: ${t.profilesMapped}`);
  lines.push(`- Duplicate source identities: ${t.duplicateSourceIdentities}`);
  lines.push(`- Duplicate destination slugs: ${t.duplicateDestinationSlugs}`);
  lines.push(`- Duplicate display names: ${t.duplicateDisplayNames}`);
  lines.push(`- Conflicting metadata entries: ${t.conflictingMetadata}`);
  lines.push('');
  lines.push('## Diagnostics', '');
  if (report.diagnostics.length === 0) lines.push('- none');
  for (const d of report.diagnostics) {
    lines.push(`- [${d.severity}] ${d.construct}: ${d.sourcePath} — ${d.reason}`);
  }
  lines.push('');
  lines.push('## Orphaned profiles', '');
  if (report.orphanedProfiles.length === 0) lines.push('- none');
  for (const o of report.orphanedProfiles) {
    lines.push(`- ${o.sourceId} (${o.sourcePath}) "${o.displayName}"`);
  }
  lines.push('');
  lines.push('## Conflicting metadata', '');
  if (report.conflicts.length === 0) lines.push('- none');
  for (const c of report.conflicts) {
    lines.push(`- [${c.kind}] ${c.sourcePath} ${c.field}=${c.value ?? 'null'} — ${c.detail}`);
  }
  lines.push('');
  if (report.importPlanImpact) {
    const i = report.importPlanImpact;
    lines.push('## Import plan diagnostic impact (before/after)', '');
    lines.push(`- Author references: ${i.authorRefReferences}`);
    lines.push(`- authorRef diagnostics before: ${i.authorRefDiagnosticsBefore}`);
    lines.push(`- authorRef diagnostics after: ${i.authorRefDiagnosticsAfter}`);
    lines.push(`- authorRef diagnostics resolved: ${i.authorRefDiagnosticsResolved}`);
    lines.push(`- Author diagnostics before: ${i.authorDiagnosticsBefore}`);
    lines.push(`- Author diagnostics after: ${i.authorDiagnosticsAfter}`);
    lines.push(`- Total unresolved diagnostics before: ${i.totalUnresolvedDiagnosticsBefore}`);
    lines.push(`- Total unresolved diagnostics after: ${i.totalUnresolvedDiagnosticsAfter}`);
    lines.push(`- Eligible ready before: ${i.eligibleReadyBefore}`);
    lines.push(`- Eligible ready after: ${i.eligibleReadyAfter}`);
    lines.push(`- Import ready after: ${i.importReadyAfter}`);
    lines.push('');
  }
  lines.push('## Evidence', '');
  for (const e of report.schemaEvidence) lines.push(`- ${e}`);
  lines.push('');
  return lines.join('\n');
}

/** Stable stringify helper re-export for callers writing deterministic artifacts. */
export function serializeDeterministic(value: unknown): string {
  return stableStringify(value);
}
