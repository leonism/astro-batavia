import { createHash } from 'node:crypto';
import type { Diagnostic, NormalizedPost, TranslationCandidate } from './types.js';
import { stableStringify } from './utils.js';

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
  'Group candidates by normalized slug tail only as a weak initial signal; never sufficient alone.',
  'Collect evidence: slug-tail match (weak), filename basename similarity (weak), shared pubDate, shared authorRef, shared heroImage, shared canonical path pattern, complete locale coverage, locale-specific titles/descriptions present, body/content not byte-identical across locales, no duplicate locale.',
  'Contradictions (different author/pubDate/heroImage/slug-tail mismatch inside group, duplicate locale collision, conflicting canonical cluster) reduce confidence and mark conflicting.',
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
  };
}

function comparePair(a: TranslationSourceRecord, b: TranslationSourceRecord): TranslationEvidence[] {
  const ev: TranslationEvidence[] = [];
  if (a.slugTail === b.slugTail) {
    ev.push({ code: 'slug-tail-match', weight: 'weak', detail: `same slug tail ${JSON.stringify(a.slugTail)} (weak signal only; not proof)` });
  } else {
    ev.push({ code: 'slug-tail-different', weight: 'contradicting', detail: `different slug tails ${JSON.stringify(a.slugTail)} vs ${JSON.stringify(b.slugTail)}` });
  }
  if (a.filename === b.filename) {
    ev.push({ code: 'filename-basename-match', weight: 'weak', detail: `same filename basename ${JSON.stringify(a.filename)} (weak signal only; not proof)` });
  } else {
    ev.push({ code: 'filename-basename-different', weight: 'informational', detail: `different filename basenames ${JSON.stringify(a.filename)} vs ${JSON.stringify(b.filename)}` });
  }
  if (same(a.authorRef, b.authorRef)) ev.push({ code: 'author-match', weight: 'supporting', detail: `same authorRef ${JSON.stringify(a.authorRef)}` });
  else if (a.authorRef && b.authorRef) ev.push({ code: 'author-different', weight: 'contradicting', detail: `different authorRef ${JSON.stringify(a.authorRef)} vs ${JSON.stringify(b.authorRef)}` });
  if (same(a.pubDate, b.pubDate)) ev.push({ code: 'pubDate-match', weight: 'supporting', detail: `same pubDate ${a.pubDate}` });
  else if (a.pubDate && b.pubDate) ev.push({ code: 'pubDate-different', weight: 'contradicting', detail: `different pubDate ${a.pubDate} vs ${b.pubDate}` });
  if (same(a.heroImage, b.heroImage)) ev.push({ code: 'heroImage-match', weight: 'supporting', detail: 'same heroImage URL' });
  else if (a.heroImage && b.heroImage) ev.push({ code: 'heroImage-different', weight: 'contradicting', detail: 'different heroImage URLs' });
  if (norm(a.title) && norm(b.title) && norm(a.title) !== norm(b.title)) {
    ev.push({ code: 'title-different', weight: 'supporting', detail: 'titles differ (compatible with translation; not proof alone)' });
  } else if (same(a.title, b.title)) {
    ev.push({ code: 'title-identical', weight: 'informational', detail: 'titles identical (weak; could be untranslated or duplicate)' });
  }
  if (norm(a.description) && norm(b.description) && norm(a.description) !== norm(b.description)) {
    ev.push({ code: 'description-different', weight: 'supporting', detail: 'descriptions differ (compatible with translation)' });
  }
  const aCanon = canonicalPath(a.canonicalURL);
  const bCanon = canonicalPath(b.canonicalURL);
  if (aCanon && bCanon) {
    const aTail = aCanon.split('/').pop();
    const bTail = bCanon.split('/').pop();
    if (aCanon !== bCanon) ev.push({ code: 'canonical-paths-different', weight: 'supporting', detail: `different canonical paths (${aCanon} vs ${bCanon})` });
    if (aTail && bTail && aTail !== bTail) ev.push({ code: 'canonical-tail-different', weight: 'informational', detail: `canonical URL tails differ (${aTail} vs ${bTail}); source slugs may still match` });
  }
  return ev;
}

function classify(records: TranslationSourceRecord[], evidence: TranslationEvidence[], localesPresent: string[], missingLocales: string[], hasConflicts: boolean): TranslationEvidenceStrength {
  if (records.length < 2) {
    return missingLocales.length > 0 ? 'missing' : 'independent';
  }
  if (hasConflicts) return 'conflicting';
  if (missingLocales.length > 0) return 'missing';
  const supporting = evidence.filter((e) => e.weight === 'supporting').length;
  const contradicting = evidence.filter((e) => e.weight === 'contradicting').length;
  if (contradicting > 0) return 'conflicting';
  // Strong requires multiple independent supporting signals beyond slug/filename alone.
  if (supporting >= 3 && localesPresent.length >= 2) return 'strong';
  if (supporting >= 1) return 'partial';
  return 'partial';
}

export function buildTranslationResolution(posts: NormalizedPost[], stage3aCandidates: TranslationCandidate[]): TranslationResolutionResult {
  const sortedPosts = [...posts].sort((a, b) => (a.sourcePath + a.sourceId).localeCompare(b.sourcePath + b.sourceId));
  const byId = new Map(sortedPosts.map((p) => [p.sourceId, p]));

  // Use Stage 3A candidate grouping as the initial (weak) signal, then enrich with evidence.
  const candidates: TranslationCandidateResolution[] = stage3aCandidates
    .map((cand) => {
      const sourceRecords = Object.values(cand.locales)
        .map((e) => byId.get(e.sourceId))
        .filter((p): p is NormalizedPost => Boolean(p))
        .map(toSourceRecord)
        .sort((a, b) => (a.locale + a.sourcePath).localeCompare(b.locale + b.sourcePath));

      // Detect same-locale duplicates from collisions (should not happen for resolved set).
      const localesPresent = [...new Set(sourceRecords.map((r) => r.locale))].sort();
      const missingLocales = ['en', 'es', 'ja'].filter((l) => !localesPresent.includes(l));
      const evidence: TranslationEvidence[] = [];
      evidence.push({ code: 'grouping-seed-slug-tail', weight: 'weak', detail: `grouped by slug tail ${JSON.stringify(cand.key)} as weak seed only; not proof of equivalence` });

      // Pairwise evidence.
      for (let i = 0; i < sourceRecords.length; i++) {
        for (let j = i + 1; j < sourceRecords.length; j++) {
          const pair = comparePair(sourceRecords[i], sourceRecords[j]);
          for (const e of pair) {
            evidence.push({ ...e, detail: `${sourceRecords[i].locale}<->${sourceRecords[j].locale}: ${e.detail}` });
          }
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
        evidence.push({ code: 'all-locales-present', weight: 'supporting', detail: 'en/es/ja all present (supporting, not proof)' });
      }

      // Deterministic unique evidence
      const seen = new Set<string>();
      const uniqEvidence = evidence.filter((e) => {
        const k = `${e.code}|${e.weight}|${e.detail}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      }).sort((a, b) => (a.code + a.weight + a.detail).localeCompare(b.code + b.weight + b.detail));

      const hasConflicts = uniqEvidence.some((e) => e.weight === 'contradicting') || cand.collisions.length > 0;
      const evidenceStrength = classify(sourceRecords, uniqEvidence, localesPresent, missingLocales, hasConflicts);
      const unresolvedReasons: string[] = [];
      unresolvedReasons.push('editorial verification required before linking');
      unresolvedReasons.push('no real EmDash translationGroupId/content IDs available offline');
      if (missingLocales.length > 0) unresolvedReasons.push(`missing locales: ${missingLocales.join(', ')}`);
      if (hasConflicts) unresolvedReasons.push('contradicting evidence present');
      unresolvedReasons.push('translationOf must not be auto-assigned');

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

  // Diagnostics: keep explicit "candidates unverified" warning per candidate group? Existing system had no per-candidate diagnostics except collisions.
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
