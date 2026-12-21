import { createHash } from 'node:crypto';
import type { Diagnostic, NormalizedPost } from './types.js';
import { stableStringify } from './utils.js';

/**
 * Stage 3D-4 taxonomy resolution (offline).
 *
 * Evidence:
 * - Source model: src/content.config.ts blog schema requires categories:string[] and tags:string[].
 * - Source values in this repo are frontmatter labels (not slugs); no taxonomy definition files exist.
 * - EmDash 1.8.0 (local inspect, /tmp/emdash-inspect2/package):
 *   - contentCreateBody.taxonomies: Record<string, string[]> termSlugs resolved in entry locale.
 *   - createTermBody: {slug?, label required, parentId?, description?, locale?, translationOf?}
 *   - term schema: {id,name,slug,label,parentId,description?,locale,translationGroup}
 *   - migration 082: UNIQUE (translation_group, locale) WHERE translation_group IS NOT NULL.
 *   - taxonomy def seed/default: category/tag defs; defs also carry locale/translationGroup.
 *   - Term identity is locale-specific row; translations share translation_group via translationOf.
 * No remote term IDs are fabricated.
 */

export type TaxonomyType = 'category' | 'tag';

export interface TaxonomySourceRef {
  sourceId: string;
  sourcePath: string;
  locale: string;
  slug: string;
  field: 'categories' | 'tags';
  index: number;
}

export interface TaxonomySourceTerm {
  /** Stable source identity: type + locale + exact original label. */
  sourceIdentity: string;
  taxonomyType: TaxonomyType;
  locale: string;
  originalLabel: string;
  normalizedLabelKey: string;
  /** Proposed destination slug (deterministic, local rule). Not a remote ID. */
  proposedSlug: string;
  /** Proposed EmDash taxonomy def name: category | tag. */
  destinationTaxonomyDef: TaxonomyType;
  destinationLocale: string;
  references: TaxonomySourceRef[];
  referenceCount: number;
  explicitlyDeclared: true;
  /** True when label appears only in one locale in source corpus (informational). */
  localeSpecificLabel: boolean;
}

export type TaxonomyMappingStatus =
  | 'resolved'
  | 'unresolved-collision'
  | 'unresolved-invalid-slug'
  | 'unresolved-ambiguous';

export interface TaxonomyMapping {
  sourceIdentity: string;
  taxonomyType: TaxonomyType;
  locale: string;
  originalLabel: string;
  proposedSlug: string;
  destinationTaxonomyDef: TaxonomyType;
  destinationLocale: string;
  referencingPostSourceIds: string[];
  referencingSourcePaths: string[];
  referenceCount: number;
  status: TaxonomyMappingStatus;
  /** Verified mapping to slug/locale/def only; never a remote EmDash record/ID. */
  mappingKind: 'proposed-term-slug';
  remoteTermId: null;
  remoteRecordVerified: false;
  evidence: string[];
  unresolvedReasons: string[];
}

export interface TaxonomyCollision {
  collisionId: string;
  taxonomyType: TaxonomyType;
  locale: string;
  proposedSlug: string;
  kind: 'slug-collision' | 'empty-slug';
  sourceIdentities: string[];
  originalLabels: string[];
  sourcePaths: string[];
  detail: string;
}

export interface TaxonomyInventory {
  version: 1;
  generatedAt: 'deterministic';
  stage: '3d4-taxonomy-translation';
  emdashVersion: '1.8.0';
  slugRule: string;
  schemaEvidence: string[];
  totals: {
    sourceReferences: number;
    /** Locale-scoped source identities (type+locale+label). */
    uniqueSourceTerms: number;
    /** Locale-scoped category identities. */
    categoryIdentities: number;
    /** Locale-scoped tag identities. */
    tagIdentities: number;
    /** Globally distinct category labels (NFC). */
    distinctCategoryLabels: number;
    /** Globally distinct tag labels (NFC). */
    distinctTagLabels: number;
    locales: string[];
  };
  terms: TaxonomySourceTerm[];
}

export interface TaxonomyResolutionReport {
  version: 1;
  generatedAt: 'deterministic';
  stage: '3d4-taxonomy-translation';
  emdashVersion: '1.8.0';
  slugRule: string;
  schemaEvidence: string[];
  totals: {
    uniqueSourceTerms: number;
    resolvedMappings: number;
    unresolvedMappings: number;
    collisions: number;
    categoryTerms: number;
    tagTerms: number;
    resolvedCategoryMappings: number;
    resolvedTagMappings: number;
    unresolvedCategoryMappings: number;
    unresolvedTagMappings: number;
    postsWithFullyResolvedTaxonomy: number;
    postsWithUnresolvedTaxonomy: number;
  };
  mappings: TaxonomyMapping[];
  collisions: TaxonomyCollision[];
  unresolved: TaxonomyMapping[];
}

export interface TaxonomyResolutionResult {
  inventory: TaxonomyInventory;
  mappings: TaxonomyMapping[];
  collisions: TaxonomyCollision[];
  report: TaxonomyResolutionReport;
  /** key: `${taxonomyType}|${locale}|${originalLabel}` -> mapping */
  bySourceKey: Map<string, TaxonomyMapping>;
}

export const TAXONOMY_SCHEMA_EVIDENCE = [
  'emdash@1.8.0 dist/entry-lock-BIH1AI48.mjs contentCreateBody.taxonomies: Record<string,string[]> termSlugs, "resolved in the entry\'s locale".',
  'emdash@1.8.0 createTermBody: {slug?, label required, parentId?, description?, locale?, translationOf?}; termSchema has locale + translationGroup.',
  'emdash@1.8.0 migration 082_taxonomy_translation_locale_unique: UNIQUE (translation_group, locale) WHERE translation_group IS NOT NULL.',
  'emdash@1.8.0 migration 045/036: taxonomy parent_id stores parent translation_group; locale-specific term rows share translation_group via translationOf.',
  'emdash@1.8.0 seed default taxonomy defs: category (hierarchical, posts) and tag (flat, posts).',
  'Source: src/content.config.ts requires blog categories:string[] and tags:string[]; values are frontmatter labels (no source slugs).',
];

export const TAXONOMY_SLUG_RULE =
  'Deterministic proposed slug: Unicode NFKD, strip combining marks, lowercase, replace non-[a-z0-9] runs with "-", trim "-". If empty, fallback "term-<sha256(label).slice(0,8)>". Rule is local/offline; EmDash may derive slugs differently when creating remote terms.';

function slugifyTermLabel(value: string): string {
  const base = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
    .trim();
  if (base) return base;
  return `term-${createHash('sha256').update(value.normalize('NFC')).digest('hex').slice(0, 8)}`;
}

function normLabelKey(value: string): string {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function sourceTermIdentity(type: TaxonomyType, locale: string, label: string): string {
  return `${type}|${locale}|${label.normalize('NFC')}`;
}

function sourceKey(type: TaxonomyType, locale: string, label: string): string {
  return `${type}|${locale}|${label.normalize('NFC')}`;
}

function collisionId(type: TaxonomyType, locale: string, slug: string): string {
  return `taxcol:${sha256(`${type}|${locale}|${slug}`)}`;
}

function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function buildTaxonomyResolution(posts: NormalizedPost[]): TaxonomyResolutionResult {
  const sortedPosts = [...posts].sort((a, b) =>
    (a.sourcePath + a.sourceId).localeCompare(b.sourcePath + b.sourceId),
  );

  const termMap = new Map<string, TaxonomySourceTerm>();
  const allLabelsByType = new Map<TaxonomyType, Map<string, Set<string>>>();

  function add(
    post: NormalizedPost,
    taxonomyType: TaxonomyType,
    field: 'categories' | 'tags',
    originalLabel: string,
    index: number,
  ) {
    const locale = post.locale;
    const id = sourceTermIdentity(taxonomyType, locale, originalLabel);
    const ref: TaxonomySourceRef = {
      sourceId: post.sourceId,
      sourcePath: post.sourcePath,
      locale,
      slug: post.slug,
      field,
      index,
    };
    const existing = termMap.get(id);
    if (existing) {
      existing.references.push(ref);
      existing.referenceCount = existing.references.length;
      return;
    }
    const proposedSlug = slugifyTermLabel(originalLabel);
    termMap.set(id, {
      sourceIdentity: id,
      taxonomyType,
      locale,
      originalLabel,
      normalizedLabelKey: normLabelKey(originalLabel),
      proposedSlug,
      destinationTaxonomyDef: taxonomyType,
      destinationLocale: locale,
      references: [ref],
      referenceCount: 1,
      explicitlyDeclared: true,
      localeSpecificLabel: false,
    });
    const byLabel = allLabelsByType.get(taxonomyType) ?? new Map<string, Set<string>>();
    const locales = byLabel.get(originalLabel.normalize('NFC')) ?? new Set<string>();
    locales.add(locale);
    byLabel.set(originalLabel.normalize('NFC'), locales);
    allLabelsByType.set(taxonomyType, byLabel);
  }

  for (const post of sortedPosts) {
    post.categories.forEach((c, i) => add(post, 'category', 'categories', c, i));
    post.tags.forEach((t, i) => add(post, 'tag', 'tags', t, i));
  }

  const terms = [...termMap.values()]
    .map((t) => {
      const locales = allLabelsByType.get(t.taxonomyType)?.get(t.originalLabel.normalize('NFC'));
      return {
        ...t,
        localeSpecificLabel: (locales?.size ?? 0) <= 1,
        references: [...t.references].sort((a, b) =>
          (a.sourcePath + a.field + a.index).localeCompare(b.sourcePath + b.field + b.index),
        ),
        referenceCount: t.references.length,
      };
    })
    .sort((a, b) => a.sourceIdentity.localeCompare(b.sourceIdentity));

  // Detect slug collisions within same taxonomy type + locale.
  const slugGroups = new Map<string, TaxonomySourceTerm[]>();
  for (const term of terms) {
    const k = `${term.taxonomyType}|${term.locale}|${term.proposedSlug}`;
    const arr = slugGroups.get(k) ?? [];
    arr.push(term);
    slugGroups.set(k, arr);
  }

  const collisions: TaxonomyCollision[] = [];
  const collisionByIdentity = new Map<string, TaxonomyCollision[]>();
  for (const [k, group] of [...slugGroups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const [taxonomyType, locale, proposedSlug] = k.split('|') as [TaxonomyType, string, string];
    if (!proposedSlug) {
      const col: TaxonomyCollision = {
        collisionId: collisionId(taxonomyType, locale, '__empty__'),
        taxonomyType,
        locale,
        proposedSlug,
        kind: 'empty-slug',
        sourceIdentities: group.map((t) => t.sourceIdentity).sort(),
        originalLabels: group.map((t) => t.originalLabel).sort(),
        sourcePaths: [...new Set(group.flatMap((t) => t.references.map((r) => r.sourcePath)))].sort(),
        detail: `Proposed slug is empty for ${taxonomyType} locale=${locale}; labels: ${group.map((t) => JSON.stringify(t.originalLabel)).join(', ')}`,
      };
      collisions.push(col);
      for (const t of group) {
        const arr = collisionByIdentity.get(t.sourceIdentity) ?? [];
        arr.push(col);
        collisionByIdentity.set(t.sourceIdentity, arr);
      }
      continue;
    }
    const distinctLabels = new Set(group.map((t) => t.originalLabel.normalize('NFC')));
    if (distinctLabels.size <= 1) continue; // same exact label repeated is one source term identity already
    const col: TaxonomyCollision = {
      collisionId: collisionId(taxonomyType, locale, proposedSlug),
      taxonomyType,
      locale,
      proposedSlug,
      kind: 'slug-collision',
      sourceIdentities: group.map((t) => t.sourceIdentity).sort(),
      originalLabels: [...distinctLabels].sort(),
      sourcePaths: [...new Set(group.flatMap((t) => t.references.map((r) => r.sourcePath)))].sort(),
      detail: `Distinct ${taxonomyType} labels in locale=${locale} slugify to "${proposedSlug}": ${group
        .map((t) => JSON.stringify(t.originalLabel))
        .sort()
        .join(', ')}`,
    };
    collisions.push(col);
    for (const t of group) {
      const arr = collisionByIdentity.get(t.sourceIdentity) ?? [];
      arr.push(col);
      collisionByIdentity.set(t.sourceIdentity, arr);
    }
  }
  collisions.sort((a, b) => a.collisionId.localeCompare(b.collisionId));

  const mappings: TaxonomyMapping[] = terms.map((term) => {
    const termCollisions = collisionByIdentity.get(term.sourceIdentity) ?? [];
    const unresolvedReasons: string[] = [];
    let status: TaxonomyMappingStatus = 'resolved';
    if (!term.proposedSlug) {
      status = 'unresolved-invalid-slug';
      unresolvedReasons.push('proposed slug is empty');
    }
    if (termCollisions.length > 0) {
      status = termCollisions.some((c) => c.kind === 'empty-slug')
        ? 'unresolved-invalid-slug'
        : 'unresolved-collision';
      for (const c of termCollisions) unresolvedReasons.push(c.detail);
    }
    const evidence = [
      `source: frontmatter ${term.taxonomyType === 'category' ? 'categories[]' : 'tags[]'} label ${JSON.stringify(term.originalLabel)} (explicit)`,
      `locale from source post lang/path: ${term.locale}`,
      `proposed destination: taxonomy=${term.destinationTaxonomyDef} locale=${term.destinationLocale} slug=${JSON.stringify(term.proposedSlug)} (local deterministic slug rule; no remote term record)`,
      `references: ${term.referenceCount} post(s)`,
    ];
    if (term.localeSpecificLabel) evidence.push('label appears only in this locale in source corpus');
    else evidence.push('same label string also appears in other locales; mapping remains locale-scoped (no cross-locale merge)');

    return {
      sourceIdentity: term.sourceIdentity,
      taxonomyType: term.taxonomyType,
      locale: term.locale,
      originalLabel: term.originalLabel,
      proposedSlug: term.proposedSlug,
      destinationTaxonomyDef: term.destinationTaxonomyDef,
      destinationLocale: term.destinationLocale,
      referencingPostSourceIds: [...new Set(term.references.map((r) => r.sourceId))].sort(),
      referencingSourcePaths: [...new Set(term.references.map((r) => r.sourcePath))].sort(),
      referenceCount: term.referenceCount,
      status,
      mappingKind: 'proposed-term-slug' as const,
      remoteTermId: null,
      remoteRecordVerified: false as const,
      evidence,
      unresolvedReasons: unresolvedReasons.sort(),
    };
  });

  mappings.sort((a, b) => a.sourceIdentity.localeCompare(b.sourceIdentity));
  const unresolved = mappings.filter((m) => m.status !== 'resolved');

  const postsWithUnresolved = new Set<string>();
  const postsWithAnyTax = new Set<string>();
  for (const post of sortedPosts) {
    const hasTax = post.categories.length > 0 || post.tags.length > 0;
    if (hasTax) postsWithAnyTax.add(post.sourceId);
    for (const [type, values] of [
      ['category', post.categories] as const,
      ['tag', post.tags] as const,
    ]) {
      for (const label of values) {
        const m = mappings.find((mm) => mm.sourceIdentity === sourceKey(type, post.locale, label));
        if (!m || m.status !== 'resolved') postsWithUnresolved.add(post.sourceId);
      }
    }
  }

  const inventory: TaxonomyInventory = {
    version: 1,
    generatedAt: 'deterministic',
    stage: '3d4-taxonomy-translation',
    emdashVersion: '1.8.0',
    slugRule: TAXONOMY_SLUG_RULE,
    schemaEvidence: TAXONOMY_SCHEMA_EVIDENCE,
    totals: {
      sourceReferences: terms.reduce((n, t) => n + t.referenceCount, 0),
      uniqueSourceTerms: terms.length,
      categoryIdentities: terms.filter((t) => t.taxonomyType === 'category').length,
      tagIdentities: terms.filter((t) => t.taxonomyType === 'tag').length,
      distinctCategoryLabels: new Set(terms.filter((t) => t.taxonomyType === 'category').map((t) => t.originalLabel.normalize('NFC'))).size,
      distinctTagLabels: new Set(terms.filter((t) => t.taxonomyType === 'tag').map((t) => t.originalLabel.normalize('NFC'))).size,
      locales: [...new Set(terms.map((t) => t.locale))].sort(),
    },
    terms,
  };

  const report: TaxonomyResolutionReport = {
    version: 1,
    generatedAt: 'deterministic',
    stage: '3d4-taxonomy-translation',
    emdashVersion: '1.8.0',
    slugRule: TAXONOMY_SLUG_RULE,
    schemaEvidence: TAXONOMY_SCHEMA_EVIDENCE,
    totals: {
      uniqueSourceTerms: mappings.length,
      resolvedMappings: mappings.filter((m) => m.status === 'resolved').length,
      unresolvedMappings: unresolved.length,
      collisions: collisions.length,
      categoryTerms: mappings.filter((m) => m.taxonomyType === 'category').length,
      tagTerms: mappings.filter((m) => m.taxonomyType === 'tag').length,
      resolvedCategoryMappings: mappings.filter((m) => m.taxonomyType === 'category' && m.status === 'resolved').length,
      resolvedTagMappings: mappings.filter((m) => m.taxonomyType === 'tag' && m.status === 'resolved').length,
      unresolvedCategoryMappings: mappings.filter((m) => m.taxonomyType === 'category' && m.status !== 'resolved').length,
      unresolvedTagMappings: mappings.filter((m) => m.taxonomyType === 'tag' && m.status !== 'resolved').length,
      postsWithFullyResolvedTaxonomy: [...postsWithAnyTax].filter((id) => !postsWithUnresolved.has(id)).length,
      postsWithUnresolvedTaxonomy: postsWithUnresolved.size,
    },
    mappings,
    collisions,
    unresolved,
  };

  const bySourceKey = new Map<string, TaxonomyMapping>();
  for (const m of mappings) bySourceKey.set(m.sourceIdentity, m);

  return { inventory, mappings, collisions, report, bySourceKey };
}

export function renderTaxonomyResolutionReportMd(report: TaxonomyResolutionReport): string {
  const lines: string[] = [];
  lines.push('# EmDash Stage 3D-4 Taxonomy Resolution Report', '');
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(`- EmDash version (evidence): ${report.emdashVersion}`);
  lines.push(`- Unique locale-scoped source identities: ${report.totals.uniqueSourceTerms}`);
  lines.push(`- Resolved mappings: ${report.totals.resolvedMappings}`);
  lines.push(`- Unresolved mappings: ${report.totals.unresolvedMappings}`);
  lines.push(`- Collisions: ${report.totals.collisions}`);
  lines.push(`- Posts fully resolved: ${report.totals.postsWithFullyResolvedTaxonomy}`);
  lines.push(`- Posts with unresolved taxonomy: ${report.totals.postsWithUnresolvedTaxonomy}`);
  lines.push('');
  lines.push('## Slug rule', '');
  lines.push(`- ${report.slugRule}`);
  lines.push('');
  lines.push('## Collisions', '');
  if (report.collisions.length === 0) lines.push('- none');
  for (const c of report.collisions) {
    lines.push(`- [${c.kind}] ${c.taxonomyType} locale=${c.locale} slug="${c.proposedSlug}": ${c.detail}`);
  }
  lines.push('');
  lines.push('## Unresolved mappings', '');
  if (report.unresolved.length === 0) lines.push('- none');
  for (const m of report.unresolved) {
    lines.push(`- ${m.taxonomyType} locale=${m.locale} label=${JSON.stringify(m.originalLabel)} slug="${m.proposedSlug}" status=${m.status}: ${m.unresolvedReasons.join('; ')}`);
  }
  lines.push('');
  lines.push('## Schema evidence', '');
  for (const e of report.schemaEvidence) lines.push(`- ${e}`);
  lines.push('');
  lines.push('## Notes', '');
  lines.push('- Mappings are proposed slug/locale/def identities only; no remote EmDash taxonomy IDs were assigned or created.');
  lines.push('- Unresolved/colliding terms remain diagnostics and must not be auto-created or merged.');
  return lines.join('\n');
}
