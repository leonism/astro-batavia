import { createHash } from 'node:crypto';
import type { Diagnostic, NormalizedPost, TranslationCandidate } from './types.js';

/**
 * Stage 3D-4 translation resolution (offline, evidence-based).
 *
 * Hard rules:
 * - Never auto-assign translationOf.
 * - Never link by filename/slug match alone.
 * - Never infer equivalence from matching title alone.
 * - No fictional groups; no source edits.
 * - Editorial status remains pending by default.
 *
 * EmDash 1.8.0 evidence (local inspect):
 * - contentCreateBody: locale?:localeCode, translationOf?:string.
 * - contentTranslationSchema/response: translationGroup, availableLocales, linked entries.
 * - migration 080: UNIQUE (translation_group, lower(locale)) WHERE deleted_at IS NULL AND translation_group IS NOT NULL.
 * - content repo create copies/inherits translation_group when translationOf is supplied.
 */

export type TranslationEvidenceStrength = 'strong' | 'partial' | 'conflicting' | 'missing' | 'independent';
export type TranslationEditorialStatus = 'pending';

export interface TranslationEvidence {
  code: string;
  weight: 'supporting' | 'weak' | 'contradicting' | 'informational';
  detail: string;
}

export interface TranslationStructure {
  blockTypes: string[];
  headingCount: number;
  headingLevels: number[];
  paragraphCount: number;
  listCount: number;
  imageCount: number;
  codeBlockCount: number;
  textLength: number;
}

export interface TranslationSourceRecord {
  sourceId: string;
  sourcePath: string;
  locale: string;
  slug: string;
  title: string;
  description?: string;
  authorRef?: string;
  pubDate?: string;
  editDate?: string;
  canonicalURL?: string;
  filename: string;
  slugTail: string;
  categoryLabels: string[];
  tagLabels: string[];
  heroImage?: string;
  structure: TranslationStructure;
}

export interface TranslationCandidateResolution {
  candidateId: string;
  /** Deterministic proposed group identity for review only; not a remote EmDash ID. */
  proposedTranslationGroupKey: string;
  sourceRecords: TranslationSourceRecord[];
  localesPresent: string[];
  missingLocales: string[];
  evidence: TranslationEvidence[];
  evidenceStrength: TranslationEvidenceStrength;
  classification: TranslationEvidenceStrength;
  /** Always pending. No automatic approval. */
  editorialStatus: TranslationEditorialStatus;
  /** Always false. */
  approved: false;
  /** Always null. No remote/real translation group ID assigned. */
  translationGroupId: null;
  /** Always null. No translationOf assigned. */
  translationOfAssignments: Record<string, null>;
  unresolvedReasons: string[];
  /** True when any contradicting evidence exists. */
  hasConflicts: boolean;
}

export interface TranslationEditorialReviewItem {
  candidateId: string;
  proposedTranslationGroupKey: string;
  localesPresent: string[];
  missingLocales: string[];
  evidenceStrength: TranslationEvidenceStrength;
  classification: TranslationEvidenceStrength;
  editorialStatus: 'pending';
  approved: false;
  decision: null;
  reviewer: null;
  reviewedAt: null;
  notes: null;
  translationGroupId: null;
  translationOfAssignments: Record<string, null>;
  sourceRecords: Array<Pick<TranslationSourceRecord, 'sourceId' | 'sourcePath' | 'locale' | 'slug' | 'title'>>;
  unresolvedReasons: string[];
  evidence: TranslationEvidence[];
}

export interface TranslationInventory {
  version: 1;
  generatedAt: 'deterministic';
  stage: '3d4-taxonomy-translation';
  emdashVersion: '1.8.0';
  schemaEvidence: string[];
  totals: {
    sourcePosts: number;
    candidates: number;
    byStrength: Record<TranslationEvidenceStrength, number>;
    missingLocaleCandidates: number;
    conflictingCandidates: number;
    approvedAutomatically: number;
    translationOfIdsAssigned: number;
  };
  candidates: TranslationCandidateResolution[];
}

export interface TranslationResolutionReport {
  version: 1;
  generatedAt: 'deterministic';
  stage: '3d4-taxonomy-translation';
  emdashVersion: '1.8.0';
  schemaEvidence: string[];
  method: string[];
  totals: TranslationInventory['totals'];
  candidates: TranslationCandidateResolution[];
}

export interface TranslationResolutionResult {
  inventory: TranslationInventory;
  report: TranslationResolutionReport;
  editorialReview: {
    version: 1;
    generatedAt: 'deterministic';
    stage: '3d4-taxonomy-translation';
    instructions: string[];
    items: TranslationEditorialReviewItem[];
  };
  diagnostics: Diagnostic[];
  /** Stage 3A-compatible candidates for existing report shape. */
  legacyCandidates: TranslationCandidate[];
}

export const TRANSLATION_SCHEMA_EVIDENCE = [
  'emdash@1.8.0 contentCreateBody: locale?:localeCode, translationOf?:string (content id).',
  'emdash@1.8.0 content repo create: translationOf resolves source.translation_group and copies/inherits group; rejects when translation already exists in locale.',
  'emdash@1.8.0 migration 080_content_translation_locale_unique: UNIQUE (translation_group, lower(locale)) WHERE deleted_at IS NULL AND translation_group IS NOT NULL.',
  'emdash@1.8.0 contentTranslationSchema: {id,slug,title,status,locale,translationGroup}; translations response includes entryLocale/defaultLocale/availableLocales.',
  'Source content has no translationOf/translationGroup IDs; only locale/slugs/canonical/titles/body evidence exists.',
];

const TRANSLATION_METHOD = [
  'Seed grouping by normalized slug tail is a weak initial signal only; never proof of equivalence.',
  'Strong corroborating metadata (supporting): shared author identity, shared publication date, shared hero image identity.',
  'Content structure (supporting, corroboration only): normalized Portable Text block-type sequence similarity, heading counts/levels, paragraph/list/image/code-block counts. textLength is recorded as informational only (not a contradiction by itself). Structural similarity is not semantic translation verification.',
  'Taxonomy (informational/supporting context): compare category/tag relationships while preserving locale-specific labels; translated labels are not required to be identical.',
  'Informational only (never counted as corroboration): localized title/description differences, canonical path differences, filename/slug-tail matches, locale coverage, textLength ratio.',
  'Conflicting: contradictory author/date/hero image, or materially different content structure on any relevant pair.',
  'Classification is per locale pair, then aggregated: a complete 3-locale candidate is strong only when every relevant locale pair has >=2 independent corroborating metadata matches and structural corroboration, with no contradictions and no missing locales. Metadata matches from different pairs are not combined. Otherwise partial (or missing/conflicting as applicable).',
  'Never auto-approve. editorialStatus is always pending; translationGroupId and translationOfAssignments are always null.',
];

function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function basenameNoExt(sourcePath: string): string {
  const base = sourcePath.split('/').pop() ?? sourcePath;
  return base.replace(/\.(md|mdx)$/i, '');
}

function slugTail(slug: string): string {
  const parts = slug.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? slug;
}

function norm(s: string | undefined): string {
  return (s ?? '').normalize('NFC').trim();
}

function same(a: string | undefined, b: string | undefined): boolean {
  const aa = norm(a);
  const bb = norm(b);
  return aa.length > 0 && aa === bb;
}

function canonicalPath(u: string | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.pathname.replace(/\/+$/, '') || '/';
  } catch {
    return null;
  }
}

function structureOf(post: NormalizedPost): TranslationStructure {
  const blocks = post.verifiedPortableText ?? [];
  const blockTypes = blocks.map((b: any) => {
    if (b?._type !== 'block') return String(b?._type ?? 'unknown');
    if (b.listItem) return `list:${b.listItem}:${b.level ?? 1}`;
    return `block:${b.style ?? 'normal'}`;
  });
  const headings = blocks.filter((b: any) => b?._type === 'block' && /^h\d$/.test(b.style ?? ''));
  const lists = blocks.filter((b: any) => b?._type === 'block' && b.listItem);
  const paragraphs = blocks.filter((b: any) => b?._type === 'block' && (b.style ?? 'normal') === 'normal' && !b.listItem);
  const images = blocks.filter((b: any) => b?._type === 'image');
  const code = blocks.filter((b: any) => b?._type === 'code');
  let textLength = 0;
  for (const b of blocks as any[]) {
    for (const c of b?.children ?? []) if (typeof c?.text === 'string') textLength += c.text.length;
    if (typeof b?.code === 'string') textLength += b.code.length;
  }
  return {
    blockTypes,
    headingCount: headings.length,
    headingLevels: headings.map((h: any) => Number(String(h.style).slice(1)) || 0),
    paragraphCount: paragraphs.length,
    listCount: lists.length,
    imageCount: images.length,
    codeBlockCount: code.length,
    textLength,
  };
}

function toSourceRecord(post: NormalizedPost): TranslationSourceRecord {
  return {
    sourceId: post.sourceId,
    sourcePath: post.sourcePath,
    locale: post.locale,
    slug: post.slug,
    title: post.title,
    description: post.description,
    authorRef: post.authorRef,
    pubDate: post.pubDate,
    editDate: post.editDate,
    canonicalURL: post.seo?.canonicalURL,
    filename: basenameNoExt(post.sourcePath),
    slugTail: slugTail(post.slug),
    categoryLabels: [...post.categories],
    tagLabels: [...post.tags],
    heroImage: post.heroImage,
    structure: structureOf(post),
  };
}

function sequenceSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  const max = Math.max(a.length, b.length);
  if (max === 0) return 1;
  // LCS length for small sequences (post bodies are small).
  const dp = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[a.length][b.length] / max;
}

function comparePair(a: TranslationSourceRecord, b: TranslationSourceRecord): TranslationEvidence[] {
  const ev: TranslationEvidence[] = [];

  // Informational grouping signals.
  if (a.slugTail === b.slugTail) {
    ev.push({ code: 'slug-tail-match', weight: 'informational', detail: `same slug tail ${JSON.stringify(a.slugTail)} (weak grouping signal only; not proof)` });
  } else {
    ev.push({ code: 'slug-tail-different', weight: 'informational', detail: `different slug tails ${JSON.stringify(a.slugTail)} vs ${JSON.stringify(b.slugTail)}` });
  }
  if (a.filename === b.filename) {
    ev.push({ code: 'filename-basename-match', weight: 'informational', detail: `same filename basename ${JSON.stringify(a.filename)} (weak grouping signal only; not proof)` });
  } else {
    ev.push({ code: 'filename-basename-different', weight: 'informational', detail: `different filename basenames ${JSON.stringify(a.filename)} vs ${JSON.stringify(b.filename)}` });
  }

  // Strong corroborating metadata.
  if (same(a.authorRef, b.authorRef)) ev.push({ code: 'author-match', weight: 'supporting', detail: `same authorRef ${JSON.stringify(a.authorRef)}` });
  else if (a.authorRef && b.authorRef) ev.push({ code: 'author-different', weight: 'contradicting', detail: `different authorRef ${JSON.stringify(a.authorRef)} vs ${JSON.stringify(b.authorRef)}` });
  else ev.push({ code: 'author-missing', weight: 'informational', detail: 'authorRef missing on one or both records' });

  if (same(a.pubDate, b.pubDate)) ev.push({ code: 'pubDate-match', weight: 'supporting', detail: `same pubDate ${a.pubDate}` });
  else if (a.pubDate && b.pubDate) ev.push({ code: 'pubDate-different', weight: 'contradicting', detail: `different pubDate ${a.pubDate} vs ${b.pubDate}` });
  else ev.push({ code: 'pubDate-missing', weight: 'informational', detail: 'pubDate missing on one or both records' });

  if (same(a.heroImage, b.heroImage)) ev.push({ code: 'heroImage-match', weight: 'supporting', detail: 'same heroImage URL' });
  else if (a.heroImage && b.heroImage) ev.push({ code: 'heroImage-different', weight: 'contradicting', detail: 'different heroImage URLs' });
  else ev.push({ code: 'heroImage-missing', weight: 'informational', detail: 'heroImage missing on one or both records' });

  // Content structure (corroborating, not semantic proof).
  const sim = sequenceSimilarity(a.structure.blockTypes, b.structure.blockTypes);
  const sameHeadings = a.structure.headingCount === b.structure.headingCount && JSON.stringify(a.structure.headingLevels) === JSON.stringify(b.structure.headingLevels);
  const countsClose = a.structure.paragraphCount === b.structure.paragraphCount && a.structure.listCount === b.structure.listCount && a.structure.imageCount === b.structure.imageCount && a.structure.codeBlockCount === b.structure.codeBlockCount;
  ev.push({
    code: 'content-structure',
    weight: sim >= 0.8 && sameHeadings ? 'supporting' : sim >= 0.5 ? 'weak' : 'contradicting',
    detail: `block-sequence similarity=${sim.toFixed(2)}; headings=${a.structure.headingCount}/${b.structure.headingCount} levels=${JSON.stringify(a.structure.headingLevels)}/${JSON.stringify(b.structure.headingLevels)}; paragraphs=${a.structure.paragraphCount}/${b.structure.paragraphCount}; lists=${a.structure.listCount}/${b.structure.listCount}; images=${a.structure.imageCount}/${b.structure.imageCount}; code=${a.structure.codeBlockCount}/${b.structure.codeBlockCount}; textLength=${a.structure.textLength}/${b.structure.textLength} (textLength informational only; structural corroboration/divergence based on block sequence, headings, and component counts)`,
  });
  if (countsClose) ev.push({ code: 'content-counts-aligned', weight: 'supporting', detail: 'paragraph/list/image/code-block counts align' });
  else ev.push({ code: 'content-counts-different', weight: 'weak', detail: 'paragraph/list/image/code-block counts differ' });
  const maxLen = Math.max(a.structure.textLength, b.structure.textLength);
  const minLen = Math.min(a.structure.textLength, b.structure.textLength);
  const lenRatio = maxLen === 0 ? 1 : minLen / maxLen;
  ev.push({ code: 'text-length-ratio', weight: 'informational', detail: `text-length ratio=${lenRatio.toFixed(2)} (informational only; not used as structural contradiction)` });

  // Taxonomy (locale-specific labels preserved; not required to match).
  const catsA = new Set(a.categoryLabels.map(norm));
  const catsB = new Set(b.categoryLabels.map(norm));
  const tagsA = new Set(a.tagLabels.map(norm));
  const tagsB = new Set(b.tagLabels.map(norm));
  const catOverlap = [...catsA].filter((x) => catsB.has(x));
  const tagOverlap = [...tagsA].filter((x) => tagsB.has(x));
  if (catOverlap.length > 0 || tagOverlap.length > 0) {
    ev.push({ code: 'taxonomy-label-overlap', weight: 'supporting', detail: `shared category/tag labels (exact string): categories=${JSON.stringify(catOverlap)} tags=${JSON.stringify(tagOverlap.slice(0, 8))} (locale-specific labels may differ without contradiction)` });
  } else {
    ev.push({ code: 'taxonomy-labels-localized-or-different', weight: 'informational', detail: `no exact category/tag label overlap; categories A=${JSON.stringify(a.categoryLabels)} B=${JSON.stringify(b.categoryLabels)} (translated/localized labels are not required to match)` });
  }

  // Informational localized differences.
  if (norm(a.title) && norm(b.title) && norm(a.title) !== norm(b.title)) {
    ev.push({ code: 'title-different', weight: 'informational', detail: 'localized titles differ (compatible with translation; not proof)' });
  } else if (same(a.title, b.title)) {
    ev.push({ code: 'title-identical', weight: 'informational', detail: 'titles identical (weak/inconclusive)' });
  }
  if (norm(a.description) && norm(b.description) && norm(a.description) !== norm(b.description)) {
    ev.push({ code: 'description-different', weight: 'informational', detail: 'localized descriptions differ (compatible with translation; not proof)' });
  }
  const aCanon = canonicalPath(a.canonicalURL);
  const bCanon = canonicalPath(b.canonicalURL);
  if (aCanon && bCanon) {
    ev.push({ code: 'canonical-paths-different', weight: 'informational', detail: `canonical paths differ (${aCanon} vs ${bCanon}); informational only` });
  }
  return ev;
}


type PairSummary = {
  pair: string;
  supportingMetadata: Set<string>;
  hasContradiction: boolean;
  hasStructuralSupport: boolean;
};

function summarizePair(a: TranslationSourceRecord, b: TranslationSourceRecord, evidence: TranslationEvidence[]): PairSummary {
  const pair = `${a.locale}<->${b.locale}`;
  const pairEvidence = evidence.filter((e) => e.detail.startsWith(`${pair}: `));
  const supportingMetadata = new Set<string>();
  for (const e of pairEvidence) {
    if (e.weight !== 'supporting') continue;
    if (e.code === 'author-match') supportingMetadata.add('author');
    if (e.code === 'pubDate-match') supportingMetadata.add('pubDate');
    if (e.code === 'heroImage-match') supportingMetadata.add('heroImage');
  }
  const hasContradiction = pairEvidence.some((e) => e.weight === 'contradicting');
  const hasStructuralSupport = pairEvidence.some((e) => e.code === 'content-structure' && e.weight === 'supporting');
  return { pair, supportingMetadata, hasContradiction, hasStructuralSupport };
}

function classifyFromPairs(
  records: TranslationSourceRecord[],
  pairSummaries: PairSummary[],
  missingLocales: string[],
  hasCandidateContradiction: boolean,
): TranslationEvidenceStrength {
  // Candidate-level contradictions (locale collisions, Stage 3A inconsistency, pair contradictions) win over all other states.
  if (hasCandidateContradiction) return 'conflicting';
  if (missingLocales.length > 0) return 'missing';
  if (records.length < 2) return 'independent';

  // Every relevant locale pair must independently show >=2 corroborating metadata signals and structural corroboration.
  const allPairsStrong = pairSummaries.length > 0 && pairSummaries.every((p) => p.supportingMetadata.size >= 2 && p.hasStructuralSupport);
  if (allPairsStrong) return 'strong';
  const anyCorroboration = pairSummaries.some((p) => p.supportingMetadata.size >= 1 || p.hasStructuralSupport);
  if (anyCorroboration) return 'partial';
  return 'partial';
}
export function buildTranslationResolution(posts: NormalizedPost[], stage3aCandidates: TranslationCandidate[]): TranslationResolutionResult {
  const sortedPosts = [...posts].sort((a, b) => (a.sourcePath + a.sourceId).localeCompare(b.sourcePath + b.sourceId));
  const byId = new Map(sortedPosts.map((p) => [p.sourceId, p]));

  const candidates: TranslationCandidateResolution[] = stage3aCandidates
    .map((cand) => {
      const sourceRecords = Object.values(cand.locales)
        .map((e) => byId.get(e.sourceId))
        .filter((p): p is NormalizedPost => Boolean(p))
        .map(toSourceRecord)
        .sort((a, b) => (a.locale + a.sourcePath).localeCompare(b.locale + b.sourcePath));

      const localesPresent = [...new Set(sourceRecords.map((r) => r.locale))].sort();
      const missingLocales = ['en', 'es', 'ja'].filter((l) => !localesPresent.includes(l));
      const evidence: TranslationEvidence[] = [];
      evidence.push({ code: 'grouping-seed-slug-tail', weight: 'informational', detail: `grouped by slug tail ${JSON.stringify(cand.key)} as weak seed only; not proof of equivalence` });

      const pairSummaries: PairSummary[] = [];
      for (let i = 0; i < sourceRecords.length; i++) {
        for (let j = i + 1; j < sourceRecords.length; j++) {
          const pairEvidence = comparePair(sourceRecords[i], sourceRecords[j]).map((e) => ({
            ...e,
            detail: `${sourceRecords[i].locale}<->${sourceRecords[j].locale}: ${e.detail}`,
          }));
          evidence.push(...pairEvidence);
          pairSummaries.push(summarizePair(sourceRecords[i], sourceRecords[j], evidence));
        }
      }

      if (cand.collisions.length > 0) {
        for (const c of cand.collisions) {
          evidence.push({ code: 'locale-collision', weight: 'contradicting', detail: `duplicate locale ${c.locale}: kept ${c.kept.sourcePath} dropped ${c.dropped.sourcePath}` });
        }
      }
      if (cand.inconsistent.length > 0) {
        for (const inc of cand.inconsistent) {
          evidence.push({ code: 'stage3a-inconsistent', weight: 'contradicting', detail: inc });
        }
      }
      if (missingLocales.length > 0) {
        evidence.push({ code: 'missing-locales', weight: 'informational', detail: `missing locales: ${missingLocales.join(', ')}` });
      }
      if (localesPresent.length === 3) {
        evidence.push({ code: 'all-locales-present', weight: 'informational', detail: 'en/es/ja all present (informational only; not proof)' });
      }

      const seen = new Set<string>();
      const uniqEvidence = evidence.filter((e) => {
        const k = `${e.code}|${e.weight}|${e.detail}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      }).sort((a, b) => (a.code + a.weight + a.detail).localeCompare(b.code + b.weight + b.detail));

      const hasConflicts =
        cand.collisions.length > 0 ||
        cand.inconsistent.length > 0 ||
        uniqEvidence.some((e) => e.weight === 'contradicting');
      // Re-summarize from unique evidence (deterministic) for classification.
      const finalPairSummaries: PairSummary[] = [];
      for (let i = 0; i < sourceRecords.length; i++) {
        for (let j = i + 1; j < sourceRecords.length; j++) {
          finalPairSummaries.push(summarizePair(sourceRecords[i], sourceRecords[j], uniqEvidence));
        }
      }
      const evidenceStrength = classifyFromPairs(sourceRecords, finalPairSummaries, missingLocales, hasConflicts);
      const unresolvedReasons: string[] = [
        'editorial verification required before linking',
        'no real EmDash translationGroupId/content IDs available offline',
        'translationOf must not be auto-assigned',
      ];
      if (missingLocales.length > 0) unresolvedReasons.push(`missing locales: ${missingLocales.join(', ')}`);
      if (hasConflicts) unresolvedReasons.push('contradicting evidence present');
      if (evidenceStrength === 'strong') unresolvedReasons.push('strong candidate still requires human approval; structural similarity is not semantic proof');

      const proposedTranslationGroupKey = `candidate:${sha256(`translation|${cand.key}|${sourceRecords.map((r) => r.sourceId).join('|')}`).slice(0, 16)}`;
      const candidateId = `translation-candidate:${cand.key}`;

      return {
        candidateId,
        proposedTranslationGroupKey,
        sourceRecords,
        localesPresent,
        missingLocales,
        evidence: uniqEvidence,
        evidenceStrength,
        classification: evidenceStrength,
        editorialStatus: 'pending' as const,
        approved: false as const,
        translationGroupId: null,
        translationOfAssignments: Object.fromEntries(sourceRecords.map((r) => [r.sourceId, null])),
        unresolvedReasons: [...new Set(unresolvedReasons)].sort(),
        hasConflicts,
      };
    })
    .sort((a, b) => a.candidateId.localeCompare(b.candidateId));

  const totals = {
    sourcePosts: sortedPosts.length,
    candidates: candidates.length,
    byStrength: {
      strong: candidates.filter((c) => c.evidenceStrength === 'strong').length,
      partial: candidates.filter((c) => c.evidenceStrength === 'partial').length,
      conflicting: candidates.filter((c) => c.evidenceStrength === 'conflicting').length,
      missing: candidates.filter((c) => c.evidenceStrength === 'missing').length,
      independent: candidates.filter((c) => c.evidenceStrength === 'independent').length,
    },
    missingLocaleCandidates: candidates.filter((c) => c.missingLocales.length > 0).length,
    conflictingCandidates: candidates.filter((c) => c.hasConflicts).length,
    approvedAutomatically: 0,
    translationOfIdsAssigned: 0,
  };

  const inventory: TranslationInventory = {
    version: 1,
    generatedAt: 'deterministic',
    stage: '3d4-taxonomy-translation',
    emdashVersion: '1.8.0',
    schemaEvidence: TRANSLATION_SCHEMA_EVIDENCE,
    totals,
    candidates,
  };

  const report: TranslationResolutionReport = {
    version: 1,
    generatedAt: 'deterministic',
    stage: '3d4-taxonomy-translation',
    emdashVersion: '1.8.0',
    schemaEvidence: TRANSLATION_SCHEMA_EVIDENCE,
    method: TRANSLATION_METHOD,
    totals,
    candidates,
  };

  const editorialReview = {
    version: 1 as const,
    generatedAt: 'deterministic' as const,
    stage: '3d4-taxonomy-translation' as const,
    instructions: [
      'Review each candidate manually. Do not treat pending as approved.',
      'Approve only when a human confirms the records are true translations of the same content.',
      'Reject when records are independent, conflicting, or only superficially similar.',
      'Defer when evidence is incomplete.',
      'Do not assign translationOf or translationGroup IDs until remote EmDash records exist and a human approves the link.',
    ],
    items: candidates.map((c) => ({
      candidateId: c.candidateId,
      proposedTranslationGroupKey: c.proposedTranslationGroupKey,
      localesPresent: c.localesPresent,
      missingLocales: c.missingLocales,
      evidenceStrength: c.evidenceStrength,
      classification: c.classification,
      editorialStatus: 'pending' as const,
      approved: false as const,
      decision: null,
      reviewer: null,
      reviewedAt: null,
      notes: null,
      translationGroupId: null,
      translationOfAssignments: c.translationOfAssignments,
      sourceRecords: c.sourceRecords.map((r) => ({
        sourceId: r.sourceId,
        sourcePath: r.sourcePath,
        locale: r.locale,
        slug: r.slug,
        title: r.title,
      })),
      unresolvedReasons: c.unresolvedReasons,
      evidence: c.evidence,
    })),
  };

  const diagnostics: Diagnostic[] = [];
  for (const c of candidates) {
    for (const r of c.sourceRecords) {
      diagnostics.push({
        sourcePath: r.sourcePath,
        locale: r.locale,
        slug: r.slug,
        construct: 'translation-candidate-unverified',
        severity: 'warning',
        reason: `Translation candidate ${c.candidateId} (${c.evidenceStrength}) requires editorial verification; no translationOf assigned.`,
        remediation: 'Review translation-resolution-report.md / translation-editorial-review.json; assign translationOf only after approval and real destination IDs exist.',
      });
    }
  }

  return { inventory, report, editorialReview, diagnostics, legacyCandidates: stage3aCandidates };
}

export function renderTranslationResolutionReportMd(report: TranslationResolutionReport): string {
  const lines: string[] = [];
  lines.push('# EmDash Stage 3D-4 Translation Resolution Report', '');
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(`- EmDash version (evidence): ${report.emdashVersion}`);
  lines.push(`- Source posts: ${report.totals.sourcePosts}`);
  lines.push(`- Candidates: ${report.totals.candidates}`);
  lines.push(`- Strong: ${report.totals.byStrength.strong}`);
  lines.push(`- Partial: ${report.totals.byStrength.partial}`);
  lines.push(`- Conflicting: ${report.totals.byStrength.conflicting}`);
  lines.push(`- Missing: ${report.totals.byStrength.missing}`);
  lines.push(`- Independent: ${report.totals.byStrength.independent}`);
  lines.push(`- Approved automatically: ${report.totals.approvedAutomatically}`);
  lines.push(`- translationOf IDs assigned: ${report.totals.translationOfIdsAssigned}`);
  lines.push('');
  lines.push('## Method', '');
  for (const m of report.method) lines.push(`- ${m}`);
  lines.push('');
  lines.push('## Candidates', '');
  for (const c of report.candidates) {
    lines.push(`### ${c.candidateId} (${c.classification}, editorial=${c.editorialStatus})`);
    lines.push(`- Proposed group key (review only): ${c.proposedTranslationGroupKey}`);
    lines.push(`- Locales present: ${c.localesPresent.join(', ') || 'none'}`);
    lines.push(`- Missing locales: ${c.missingLocales.join(', ') || 'none'}`);
    lines.push(`- translationGroupId: ${c.translationGroupId ?? 'null (unassigned)'}`);
    lines.push(`- translationOf assigned: none`);
    lines.push('- Records:');
    for (const r of c.sourceRecords) {
      lines.push(`  - [${r.locale}] ${r.sourcePath} | slug=${r.slug} | title=${JSON.stringify(r.title)}`);
    }
    lines.push('- Evidence:');
    for (const e of c.evidence) lines.push(`  - (${e.weight}) ${e.code}: ${e.detail}`);
    lines.push('- Unresolved:');
    for (const u of c.unresolvedReasons) lines.push(`  - ${u}`);
    lines.push('');
  }
  lines.push('## Schema evidence', '');
  for (const e of report.schemaEvidence) lines.push(`- ${e}`);
  lines.push('');
  lines.push('## Safety', '');
  lines.push('- No translationOf IDs assigned.');
  lines.push('- No remote translation groups created.');
  lines.push('- No candidate auto-approved.');
  return lines.join('\n');
}
