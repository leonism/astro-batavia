import type { Diagnostic } from '../types.js';
import type { ImportPlan, ImportReport } from './types.js';

export interface MappingRule {
  sourceField: string;
  destinationField: string;
  expectedType: string;
  transformation: string;
  evidence: string;
  status: 'verified' | 'conditional' | 'unsupported';
  notes?: string;
}

export interface DiagnosticClass {
  construct: string;
  category: string;
  count: number;
  severity: 'warning' | 'error';
  status: 'mapped' | 'preserved-unresolved' | 'blocked' | 'unsupported';
  disposition: string;
  remediation: string;
}

export interface MappingReport {
  version: 1;
  generatedAt: 'deterministic';
  stage: '3c-schema-mapping';
  emdashVersion: '1.8.0';
  schemaEvidence: string[];
  totals: {
    diagnostics: number;
    errors: number;
    warnings: number;
    unresolvedFields: number;
    eligible: number;
    excluded: number;
    importReady: number;
    byCategory: Record<string, number>;
  };
  mappings: MappingRule[];
  diagnosticClasses: DiagnosticClass[];
  media: {
    totalReferences: number;
    localAvailable: number;
    missingLocal: number;
    external: number;
    needsManualReview: number;
    requiresUploadManifest: number;
    notes: string[];
    sample: Array<Record<string, unknown>>;
  };
  localization: {
    supportedLocales: string[];
    translationCandidates: number;
    verifiedLinks: number;
    unlinked: number;
    rule: string;
  };
  routesAndSlugs: {
    preserved: boolean;
    rule: string;
    collisionCount: number | null;
    collisions: Array<{ key: string; sourcePaths: string[]; sourceIds: string[] }>;
    evaluated: boolean;
  };
  authors: { rule: string; unresolvedCount: number };
  taxonomies: { rule: string; unresolvedCount: number };
}

const SCHEMA_EVIDENCE = [
  'emdash@1.8.0 package (local inspect): dist/entry-lock-BIH1AI48.mjs schemas contentCreateBody/contentUpdateBody/contentItemSchema/contentSeoInput/bylineCreateBody/bylineUpdateBody/createTermBody/termSchema.',
  'contentCreateBody: {data:Record<string,unknown>(required), slug?:string|null, status?:enum[draft], bylines?:[{bylineId,roleLabel?}], locale?:localeCode, translationOf?:string, seo?:ContentSeoInput, taxonomies?:Record<string,string[]> (termSlugs resolved in entry locale), references?:Record<string,string[]>, publishedAt?:datetime|null, createdAt?:datetime|null, migrateBlocks?, replaceBlocks?}.',
  'contentUpdateBody: data/slug/status(enum[draft])/authorId/bylines/_rev/seo/taxonomies/references/publishedAt/createdAt/overrideLock; no locale/translationOf.',
  'ContentSeoInput: {title?:string<=200, description?:string<=500, image?:string|null (URL or /_emdash/api/media/file/<storageKey>, not media ID), canonical?:httpUrl|null, noIndex?:boolean}.',
  'bylineCreateBody: {slug required ^[a-z][a-z0-9-]*$, displayName required, bio?, avatarMediaId?, websiteUrl?, userId?, isGuest?, locale?, translationOf?, customFields?}.',
  'Term: {id,name,slug,label,parentId,description?,locale,translationGroup}; createTermBody: {slug?,label required,parentId?,description?,locale?,translationOf?}. Taxonomy assignments on content are termSlugs per taxonomy name.',
  'contentItemSchema status: draft|published|scheduled (runtime field); create/update schema status enum observed as draft only in inspected build.',
];

const MAPPINGS: MappingRule[] = [
  {
    sourceField: 'post.frontmatter.title',
    destinationField: 'contentCreateBody.data.title',
    expectedType: 'string',
    transformation: 'copy (required)',
    evidence: SCHEMA_EVIDENCE[1],
    status: 'verified',
  },
  {
    sourceField: 'post.body (markdown/mdx)',
    destinationField: 'contentCreateBody.data.content',
    expectedType: 'Portable Text block[]',
    transformation: 'AST->PT blocks; code-block nodes excluded as blocked',
    evidence: SCHEMA_EVIDENCE[1] + ' + Stage 3A PT converter',
    status: 'conditional',
    notes: 'Only verified PT blocks emitted; codeBlock intermediate nodes block record.',
  },
  {
    sourceField: 'post.frontmatter.description',
    destinationField: 'contentCreateBody.data.excerpt + seo.description',
    expectedType: 'string',
    transformation: 'copy; also used as seo.description fallback',
    evidence: SCHEMA_EVIDENCE[1] + ' / ' + SCHEMA_EVIDENCE[3],
    status: 'verified',
  },
  {
    sourceField: 'post.frontmatter.slug (locale-prefixed route path)',
    destinationField: 'contentCreateBody.slug + locale',
    expectedType: 'slug string + localeCode',
    transformation: 'use leaf slug; keep locale separate; preserve full source slug/route hint',
    evidence: SCHEMA_EVIDENCE[1],
    status: 'conditional',
    notes: 'Route/prefix strategy must be confirmed on real EmDash project.',
  },
  {
    sourceField: 'post.frontmatter.lang',
    destinationField: 'contentCreateBody.locale',
    expectedType: 'localeCode',
    transformation: 'copy supported locale (en/es/ja)',
    evidence: SCHEMA_EVIDENCE[1],
    status: 'verified',
  },
  {
    sourceField: 'post.frontmatter.pubDate',
    destinationField: 'contentCreateBody.publishedAt',
    expectedType: 'ISO datetime string',
    transformation: 'map to publishedAt only; createdAt omitted',
    evidence: SCHEMA_EVIDENCE[1],
    status: 'conditional',
    notes: 'No evidence pubDate == createdAt; source date preserved.',
  },
  {
    sourceField: 'post.frontmatter.pubDate',
    destinationField: 'contentCreateBody.createdAt',
    expectedType: 'ISO datetime string',
    transformation: 'NOT mapped (insufficient evidence)',
    evidence: SCHEMA_EVIDENCE[1],
    status: 'unsupported',
  },
  {
    sourceField: 'post.frontmatter.categories[]',
    destinationField: 'contentCreateBody.taxonomies.category[]',
    expectedType: 'termSlug[]',
    transformation:
      'emit deterministic proposed termSlugs only when mapping is unambiguous and collision-free; unresolved/colliding values remain diagnostics (no remote term IDs/records)',
    evidence: SCHEMA_EVIDENCE[1] + ' / ' + SCHEMA_EVIDENCE[5] + ' / Stage 3D-4 taxonomy-resolution-report.json',
    status: 'conditional',
    notes: 'Resolved mapping != remote term record. Write mode must create/verify real EmDash terms before import.',
  },
  {
    sourceField: 'post.frontmatter.tags[]',
    destinationField: 'contentCreateBody.taxonomies.tag[]',
    expectedType: 'termSlug[]',
    transformation:
      'emit deterministic proposed termSlugs only when mapping is unambiguous and collision-free; unresolved/colliding values remain diagnostics (no remote term IDs/records)',
    evidence: SCHEMA_EVIDENCE[1] + ' / ' + SCHEMA_EVIDENCE[5] + ' / Stage 3D-4 taxonomy-resolution-report.json',
    status: 'conditional',
  },
  {
    sourceField: 'post.frontmatter.author',
    destinationField: 'contentCreateBody.bylines[].bylineId (resolved)',
    expectedType: 'bylineId string',
    transformation: 'preserve author ref; no bylineId resolution',
    evidence: SCHEMA_EVIDENCE[1] + ' / ' + SCHEMA_EVIDENCE[4],
    status: 'unsupported',
  },
  {
    sourceField: 'post.frontmatter.heroImage',
    destinationField: 'contentCreateBody.data.featured_image (media id/ref)',
    expectedType: 'EmDash media reference',
    transformation: 'preserve local path/URL; no upload/id mapping',
    evidence: SCHEMA_EVIDENCE[1] + ' / ' + SCHEMA_EVIDENCE[3],
    status: 'unsupported',
  },
  {
    sourceField: 'post.frontmatter.heroImage.alt',
    destinationField: 'featured_image alt/SEO image metadata',
    expectedType: 'string',
    transformation: 'preserve; no verified target field mapping',
    evidence: SCHEMA_EVIDENCE[1],
    status: 'unsupported',
  },
  {
    sourceField: 'post.frontmatter.seo.canonicalURL',
    destinationField: 'contentCreateBody.seo.canonical',
    expectedType: 'httpUrl',
    transformation: 'copy when present',
    evidence: SCHEMA_EVIDENCE[3],
    status: 'verified',
  },
  {
    sourceField: 'post.frontmatter.seo.robots',
    destinationField: 'contentCreateBody.seo.noIndex',
    expectedType: 'boolean',
    transformation: 'set noIndex=true when robots contains noindex',
    evidence: SCHEMA_EVIDENCE[3],
    status: 'conditional',
  },
  {
    sourceField: 'post.frontmatter.seo.image',
    destinationField: 'contentCreateBody.seo.image',
    expectedType: 'URL/path (not media ID)',
    transformation: 'NOT mapped (local path, not verified URL/storage path)',
    evidence: SCHEMA_EVIDENCE[3],
    status: 'unsupported',
  },
  {
    sourceField: 'post.frontmatter.draft',
    destinationField: 'contentCreateBody.status',
    expectedType: 'enum[draft]',
    transformation: 'always draft in offline plan',
    evidence: SCHEMA_EVIDENCE[1],
    status: 'conditional',
  },
  {
    sourceField: 'translation equivalence',
    destinationField: 'contentCreateBody.translationOf',
    expectedType: 'content id string',
    transformation: 'NOT auto-linked; candidates reported only',
    evidence: SCHEMA_EVIDENCE[1],
    status: 'unsupported',
  },
  {
    sourceField: 'author.slug',
    destinationField: 'bylineCreateBody.slug',
    expectedType: 'string ^[a-z][a-z0-9-]*$',
    transformation: 'copy; validate pattern; invalid => excluded',
    evidence: SCHEMA_EVIDENCE[4],
    status: 'verified',
  },
  {
    sourceField: 'author.name',
    destinationField: 'bylineCreateBody.displayName',
    expectedType: 'string',
    transformation: 'copy',
    evidence: SCHEMA_EVIDENCE[4],
    status: 'verified',
  },
  {
    sourceField: 'author.bio',
    destinationField: 'bylineCreateBody.bio',
    expectedType: 'string|null',
    transformation: 'copy text',
    evidence: SCHEMA_EVIDENCE[4],
    status: 'verified',
  },
  {
    sourceField: 'author.lang',
    destinationField: 'bylineCreateBody.locale',
    expectedType: 'localeCode',
    transformation: 'copy when present',
    evidence: SCHEMA_EVIDENCE[4],
    status: 'verified',
  },
  {
    sourceField: 'author.avatar',
    destinationField: 'bylineCreateBody.avatarMediaId',
    expectedType: 'media id string',
    transformation: 'preserve source URL/path; no upload/id mapping',
    evidence: SCHEMA_EVIDENCE[4],
    status: 'unsupported',
  },
  {
    sourceField: 'author.isGuest (not in source)',
    destinationField: 'bylineCreateBody.isGuest',
    expectedType: 'boolean',
    transformation: 'omit; never infer',
    evidence: SCHEMA_EVIDENCE[4],
    status: 'verified',
    notes: 'Unknown preserved as unresolved diagnostic.',
  },
  {
    sourceField: 'author.social/role/bodyMarkdown/unknownFrontmatter',
    destinationField: 'no verified byline field',
    expectedType: 'varies',
    transformation: 'preserve only; report unresolved',
    evidence: SCHEMA_EVIDENCE[4],
    status: 'unsupported',
  },
];

function categoryFor(construct: string): string {
  if (
    [
      'authorRef',
      'authorImage',
      'authorURL',
      'avatar',
      'bodyMarkdown',
      'isGuest',
      'role',
      'social',
      'byline-slug',
    ].includes(construct)
  )
    return 'author';
  if (['heroImage', 'heroImageAlt', 'featured-image-unverified'].includes(construct))
    return 'media';
  if (construct.startsWith('taxonomy-')) return 'taxonomy';
  if (construct.startsWith('seo') || construct === 'seo') return 'seo';
  if (['pubDate-mapping', 'editDate', 'publishedAt', 'createdAt'].includes(construct))
    return 'dates';
  if (
    ['translation-collision', 'translationOf', 'translation-candidates-unverified'].includes(
      construct,
    )
  )
    return 'localization';
  if (['slug-mapping', 'slug-format', 'route'].includes(construct)) return 'routes-slugs';
  if (
    [
      'unknownFrontmatter',
      'comment',
      'keywords',
      'readingTime',
      'faqs',
      'review',
      'license',
      'acquireLicensePage',
      'creditText',
      'copyrightNotice',
      'creator',
    ].includes(construct)
  )
    return 'unknown-or-unsupported-frontmatter';
  if (['intermediate-nodes', 'payload-pt-block', 'codeBlock', 'portable-text'].includes(construct))
    return 'portable-text';
  return 'schema-mismatch';
}

function isExternalValue(v: unknown): boolean {
  return (
    typeof v === 'string' &&
    (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(v) ||
      v.startsWith('//') ||
      /^(mailto|data|tel):/i.test(v))
  );
}

function dispositionFor(
  category: string,
  construct: string,
): Pick<DiagnosticClass, 'status' | 'disposition' | 'remediation'> {
  if (construct === 'isGuest')
    return {
      status: 'mapped',
      disposition: 'Mapped by omission (no guess). isGuest not emitted.',
      remediation: 'Set only with verified source/curation evidence.',
    };
  if (construct === 'pubDate-mapping')
    return {
      status: 'mapped',
      disposition: 'Mapped to publishedAt only; createdAt intentionally omitted.',
      remediation: 'Confirm createdAt semantics before write mode.',
    };
  if (construct === 'slug-mapping')
    return {
      status: 'mapped',
      disposition: 'Mapped to leaf slug + locale; full route preserved.',
      remediation: 'Confirm real EmDash route/prefix behavior before write mode.',
    };
  if (category === 'media')
    return {
      status: 'preserved-unresolved',
      disposition: 'Source reference preserved; no upload/ID mapping.',
      remediation: 'Build upload manifest and map EmDash media IDs in write-mode stage.',
    };
  if (category === 'author' && construct === 'authorRef')
    return {
      status: 'preserved-unresolved',
      disposition: 'Author ref preserved; no bylineId resolution.',
      remediation: 'Resolve/create bylines in EmDash and map source author -> bylineId.',
    };
  if (category === 'taxonomy')
    return {
      status: 'preserved-unresolved',
      disposition: 'Source labels preserved; taxonomies not emitted.',
      remediation: 'Resolve/create term slugs per locale in EmDash, then map.',
    };
  if (category === 'localization')
    return {
      status: 'preserved-unresolved',
      disposition: 'Candidates/relations preserved; no auto-link.',
      remediation: 'Link translationOf only with verified source/target IDs.',
    };
  if (category === 'portable-text')
    return {
      status: 'blocked',
      disposition: 'Blocked/excluded until schema support verified.',
      remediation: 'Verify EmDash PT/code-block support; then remap.',
    };
  if (category === 'routes-slugs')
    return {
      status: 'preserved-unresolved',
      disposition: 'Source slug/route preserved; destination mapping conditional.',
      remediation: 'Verify route strategy in target EmDash project.',
    };
  return {
    status: 'preserved-unresolved',
    disposition: 'Preserved in plan record; no verified EmDash target field mapping.',
    remediation: 'Map only after schema verification or explicit custom-field decision.',
  };
}

export function buildMappingReport(input: {
  importReport: ImportReport;
  importPlan: ImportPlan;
  stage3aReport: any;
  mediaInventory?: any;
}): MappingReport {
  const diagnostics = input.importReport.diagnostics;
  const byConstruct = new Map<string, Diagnostic[]>();
  for (const d of diagnostics) {
    const arr = byConstruct.get(d.construct) || [];
    arr.push(d);
    byConstruct.set(d.construct, arr);
  }

  const classes: DiagnosticClass[] = [...byConstruct.entries()]
    .map(([construct, items]) => {
      const category = categoryFor(construct);
      const disp = dispositionFor(category, construct);
      return {
        construct,
        category,
        count: items.length,
        severity: (items.some((i) => i.severity === 'error') ? 'error' : 'warning') as
          'error' | 'warning',
        ...disp,
      };
    })
    .sort(
      (a, b) =>
        a.category.localeCompare(b.category) ||
        b.count - a.count ||
        a.construct.localeCompare(b.construct),
    );

  const byCategory: Record<string, number> = {};
  for (const c of classes) byCategory[c.category] = (byCategory[c.category] || 0) + c.count;

  const inventoryEntries = (input.mediaInventory?.entries || []) as Array<any>;
  const media = (inventoryEntries.length > 0 ? inventoryEntries : input.stage3aReport?.media || []) as Array<any>;
  const classified = media.some((m) => typeof m.classification === 'string');
  const external = classified
    ? media.filter((m) => m.classification === 'external-http-url').length
    : media.filter((m) => m.kind === 'external' || isExternalValue(m.value)).length;
  const missingLocal = classified
    ? media.filter(
        (m) =>
          (m.classification === 'relative-asset-path' ||
            m.classification === 'absolute-local-path') &&
          m.localExists === false,
      ).length
    : media.filter(
        (m) =>
          (m.kind === 'local' || (!isExternalValue(m.value) && m.kind !== 'external')) &&
          m.localAvailable === false,
      ).length;
  const localAvailableCount = classified
    ? media.filter((m) => m.classification === 'local-repo-asset').length
    : media.filter(
        (m) =>
          (m.kind === 'local' || (!isExternalValue(m.value) && m.kind !== 'external')) &&
          m.localAvailable === true,
      ).length;
  const needsManualReview = classified
    ? media.filter((m) => m.uploadReady !== true).length
    : media.filter((m) => m.requiresManualReview === true).length;

  return {
    version: 1,
    generatedAt: 'deterministic',
    stage: '3c-schema-mapping',
    emdashVersion: '1.8.0',
    schemaEvidence: SCHEMA_EVIDENCE,
    totals: {
      diagnostics: diagnostics.length,
      errors: diagnostics.filter((d) => d.severity === 'error').length,
      warnings: diagnostics.filter((d) => d.severity === 'warning').length,
      unresolvedFields: input.importReport.totals.unresolvedFields,
      eligible: input.importReport.totals.eligible,
      excluded: input.importReport.totals.excluded,
      importReady: input.importReport.totals.eligibleReady,
      byCategory,
    },
    mappings: MAPPINGS,
    diagnosticClasses: classes,
    media: {
      totalReferences: media.length,
      localAvailable: localAvailableCount,
      missingLocal,
      external,
      needsManualReview,
      requiresUploadManifest: media.length,
      notes: [
        'No R2 uploads performed. No remote media hashing/asset creation.',
        classified
          ? 'Classifications are exclusive per reference; localAvailable + missingLocal + external may be less than totalReferences when invalid/unsupported/data-URI/ambiguous references exist.'
          : 'Categories are mutually exclusive by source value: localAvailable + missingLocal + external = totalReferences.',
        'External URLs are not counted as missing local files.',
        'Local paths and external URLs preserved as source references.',
        'Stage 3D-3 inventory artifacts carry classification, SHA-256, duplicate groups, and proposed R2 keys; R2 keys are not EmDash media IDs.',
        'Future write-mode stage must upload assets, capture returned media IDs/storage keys, then map featured_image/avatar/seo.image appropriately.',
      ],
      sample: media.slice(0, 10),
    },
    localization: {
      supportedLocales: ['en', 'es', 'ja'],
      translationCandidates: input.importReport.totals.translationCandidatesUnverified,
      verifiedLinks: 0,
      unlinked: input.importReport.totals.translationCandidatesUnverified,
      rule: 'No auto-linking. translationOf set only with verified source-target content ID equivalence evidence.',
    },
    routesAndSlugs: (() => {
      const groups = new Map<string, { sourcePaths: string[]; sourceIds: string[] }>();
      let evaluated = true;
      for (const r of input.importPlan.records) {
        if (r.eligibility !== 'eligible') continue; // excluded/unsupported not planned for import
        const p: any = r.payload;
        const collection = r.mapping.targetCollection || r.contentType;
        const locale = p?.locale ?? (r.contentType === 'author' ? 'n/a' : undefined);
        const slug = p?.slug;
        if (!collection || !locale || !slug) {
          evaluated = false;
          continue;
        }
        const key = `${collection}|${locale}|${slug}`;
        const g = groups.get(key) || { sourcePaths: [], sourceIds: [] };
        g.sourcePaths.push(r.sourcePath);
        g.sourceIds.push(r.sourceId);
        groups.set(key, g);
      }
      const collisions = [...groups.entries()]
        .filter(([, g]) => g.sourceIds.length > 1)
        .map(([key, g]) => ({
          key,
          sourcePaths: g.sourcePaths.sort(),
          sourceIds: g.sourceIds.sort(),
        }))
        .sort((a, b) => a.key.localeCompare(b.key));
      return {
        preserved: true,
        rule: 'Preserve source locale-prefixed slugs/routes. Destination uses leaf slug + separate locale; full route preserved in record. Collision identity: posts posts|<locale>|<slug>, authors author|<locale-or-n/a>|<slug>. No public Astro route changes.',
        collisionCount: evaluated ? collisions.length : null,
        collisions,
        evaluated,
      };
    })(),
    authors: {
      rule: 'Author profiles map to byline-profile payloads only. No user account creation. No guest-status inference. No missing author invention.',
      unresolvedCount: byCategory['author'] || 0,
    },
    taxonomies: {
      rule: 'Stage 3D-4 emits deterministic proposed termSlugs only for unambiguous, collision-free mappings; unresolved/colliding values remain diagnostics. No remote taxonomy IDs/records created. No silent merge/dedupe across distinct terms.',
      unresolvedCount: byCategory['taxonomy'] || 0,
    },
  };
}

export function renderMappingReportMd(report: MappingReport): string {
  const lines: string[] = [];
  lines.push('# EmDash Stage 3C Mapping Report', '');
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(`- EmDash version (evidence): ${report.emdashVersion}`);
  lines.push(
    `- Diagnostics: ${report.totals.diagnostics} (errors ${report.totals.errors}, warnings ${report.totals.warnings})`,
  );
  lines.push(
    `- Eligible/excluded/importReady: ${report.totals.eligible}/${report.totals.excluded}/${report.totals.importReady}`,
  );
  lines.push('');
  lines.push('## Diagnostic classes', '');
  lines.push('| Category | Construct | Count | Severity | Status | Disposition |');
  lines.push('|---|---|---:|---|---|---|');
  for (const c of report.diagnosticClasses) {
    lines.push(
      `| ${c.category} | ${c.construct} | ${c.count} | ${c.severity} | ${c.status} | ${c.disposition} |`,
    );
  }
  lines.push('');
  lines.push('## Category totals', '');
  for (const [k, v] of Object.entries(report.totals.byCategory).sort((a, b) => b[1] - a[1]))
    lines.push(`- ${k}: ${v}`);
  lines.push('');
  lines.push('## Media', '');
  lines.push(`- total references: ${report.media.totalReferences}`);
  lines.push(`- local available: ${report.media.localAvailable}`);
  lines.push(`- missing local: ${report.media.missingLocal}`);
  lines.push(`- external URLs: ${report.media.external}`);
  lines.push(`- needs manual review: ${report.media.needsManualReview}`);
  for (const n of report.media.notes) lines.push(`- ${n}`);
  lines.push('');
  lines.push('## Localization / routes / authors / taxonomies', '');
  lines.push(`- locales: ${report.localization.supportedLocales.join(', ')}`);
  lines.push(
    `- translation candidates: ${report.localization.translationCandidates} (verified ${report.localization.verifiedLinks}, unlinked ${report.localization.unlinked})`,
  );
  lines.push(`- ${report.localization.rule}`);
  lines.push(
    `- routes preserved: ${report.routesAndSlugs.preserved}. ${report.routesAndSlugs.rule}`,
  );
  lines.push(`- authors: ${report.authors.rule}`);
  lines.push(`- taxonomies: ${report.taxonomies.rule}`);
  lines.push('');
  lines.push('## Schema evidence', '');
  for (const e of report.schemaEvidence) lines.push(`- ${e}`);
  lines.push('');
  return lines.join('\n');
}
