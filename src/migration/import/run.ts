import fs from 'node:fs/promises';
import path from 'node:path';
import { discoverSources } from '../discover.js';
import { normalizeDocument } from '../normalize.js';
import {
  buildManifest,
  buildReport,
  buildTranslationCandidates,
  collectMedia,
} from '../analyze.js';
import type { NormalizedAuthor, NormalizedPost } from '../types.js';
import { stableStringify } from '../utils.js';
import { buildImportPlan } from './adapter.js';
import { buildMappingReport, renderMappingReportMd } from './mapping-report.js';
import { buildBylineResolution, renderBylineResolutionReportMd } from './byline.js';
import {
  loadBylineAdjudicationFile,
  validateBylineAdjudications,
  renderBylineAdjudicationMd,
  serializeBylineAdjudication,
} from './byline-adjudication.js';
import { buildMediaInventory, renderMediaInventoryReportMd } from '../media.js';
import { buildTaxonomyResolution, renderTaxonomyResolutionReportMd } from '../taxonomy.js';
import { buildTranslationResolution, renderTranslationResolutionReportMd } from '../translation.js';
import {
  buildMigrationReadiness,
  renderMigrationExceptionsReportMd,
  renderMigrationReadinessReportMd,
} from '../readiness.js';

export interface ImportRunOptions {
  rootDir: string;
  outDir: string;
  blogDir?: string;
  authorsDir?: string;
  bylineAdjudicationPath?: string;
}

export async function runImportPlanDryRun(opts: ImportRunOptions) {
  const { documents, diagnostics: discoveryDiagnostics } = await discoverSources({
    rootDir: opts.rootDir,
    blogDir: opts.blogDir,
    authorsDir: opts.authorsDir,
  });

  const normalized = documents.map((source) => {
    const r = normalizeDocument(source);
    const extra = discoveryDiagnostics.filter((d) => d.sourcePath === source.relativePath);
    const diagnostics = [...extra, ...r.diagnostics];
    const blocked = r.blocked || diagnostics.some((d) => d.severity === 'error');
    return { source, normalized: r.document, diagnostics, blocked };
  });

  const manifest = buildManifest(normalized);
  const posts = normalized
    .map((n) => n.normalized)
    .filter((n): n is NormalizedPost => n?.contentType === 'post');
  const authors = normalized
    .map((n) => n.normalized)
    .filter((n): n is NormalizedAuthor => n?.contentType === 'author');
  const media = collectMedia(normalized, opts.rootDir);
  const mediaInventory = buildMediaInventory(media, opts.rootDir);
  const translationCandidates = buildTranslationCandidates(posts);
  const taxonomy = buildTaxonomyResolution(posts);
  const translation = buildTranslationResolution(posts, translationCandidates);
  // collision diagnostics mirrored like Stage 3A
  for (const cand of translationCandidates) {
    for (const c of cand.collisions) {
      const entry = normalized.find((n) => n.normalized?.sourcePath === c.dropped.sourcePath);
      if (entry) {
        entry.diagnostics.push({
          sourcePath: c.dropped.sourcePath,
          locale: c.locale,
          slug: c.dropped.slug,
          construct: 'translation-collision',
          severity: 'error',
          reason: `Translation candidate collision for key "${cand.key}" locale ${c.locale}; kept ${c.kept.sourcePath} (${c.kept.sourceId}), conflicted ${c.dropped.sourcePath} (${c.dropped.sourceId})`,
          remediation: 'Review candidate grouping manually; do not auto-link translations.',
        });
        entry.blocked = true;
      }
    }
  }
  for (const d of translation.diagnostics) {
    const entry = normalized.find((n) => n.normalized?.sourcePath === d.sourcePath);
    if (entry) entry.diagnostics.push(d);
  }
  const manifest2 = buildManifest(normalized);
  const stage3a = buildReport({
    sources: documents,
    normalized,
    manifest: manifest2,
    media,
    translationCandidates,
    authors,
  });

  const adjudicationPath =
    opts.bylineAdjudicationPath ??
    path.join(opts.rootDir, 'src/migration/adjudication/byline-adjudication.json');
  const adjudication = await loadBylineAdjudicationFile(adjudicationPath, {
    required: !!opts.bylineAdjudicationPath,
  });
  const preliminaryByline = buildBylineResolution({ posts, authors, adjudications: [] });
  const bylineAdjudications = validateBylineAdjudications(
    adjudication.file,
    authors,
    posts,
    preliminaryByline.report.postReferences,
  );

  const { plan, report, byline, mediaImpact } = buildImportPlan({
    manifest: manifest2,
    posts,
    authors,
    reportTranslationCandidatesCount: translationCandidates.length,
    mediaInventory: mediaInventory.inventory,
    taxonomy,
    bylineAdjudications,
  });
  // Fail closed on adjudication input/parse errors.
  // Validation diagnostics are already incorporated via byline resolution/report.
  for (const d of adjudication.diagnostics) {
    report.diagnostics.push(d);
  }
  mediaInventory.report.importPlanImpact = mediaImpact;
  const readiness = buildMigrationReadiness({
    importPlan: plan,
    importReport: report,
    byline: byline.report,
    taxonomy: taxonomy.report,
    translation: translation.report,
    media: mediaInventory.report,
  });

  await fs.mkdir(opts.outDir, { recursive: true });
  await fs.writeFile(
    path.join(opts.outDir, 'import-plan.json'),
    stableStringify(plan) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'import-report.json'),
    stableStringify(report) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'import-report.md'),
    renderImportReport(report, plan) + '\n',
    'utf8',
  );

  const mappingReport = buildMappingReport({
    importReport: report,
    importPlan: plan,
    stage3aReport: stage3a,
    mediaInventory: mediaInventory.inventory,
  });
  await fs.writeFile(
    path.join(opts.outDir, 'mapping-report.json'),
    stableStringify(mappingReport) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'mapping-report.md'),
    renderMappingReportMd(mappingReport) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'byline-mapping.json'),
    stableStringify(byline.manifest) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'byline-resolution-report.json'),
    stableStringify(byline.report) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'byline-resolution-report.md'),
    renderBylineResolutionReportMd(byline.report) + '\n',
    'utf8',
  );
  if (adjudication.file) {
    await fs.writeFile(
      path.join(opts.outDir, 'byline-adjudication.json'),
      serializeBylineAdjudication(adjudication.file),
      'utf8',
    );
    await fs.writeFile(
      path.join(opts.outDir, 'byline-adjudication-report.md'),
      renderBylineAdjudicationMd(adjudication.file, bylineAdjudications) + '\n',
      'utf8',
    );
  }
  await fs.writeFile(
    path.join(opts.outDir, 'media-inventory.json'),
    stableStringify(mediaInventory.inventory) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'media-inventory-report.json'),
    stableStringify(mediaInventory.report) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'media-inventory-report.md'),
    renderMediaInventoryReportMd(mediaInventory.report) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'media-upload-manifest.json'),
    stableStringify(mediaInventory.uploadManifest) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'media-duplicate-groups.json'),
    stableStringify(mediaInventory.duplicateGroups) + '\n',
    'utf8',
  );
  // Stage 3D-4 taxonomy/translation resolution artifacts.
  await fs.writeFile(
    path.join(opts.outDir, 'taxonomy-inventory.json'),
    stableStringify(taxonomy.inventory) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'taxonomy-mapping.json'),
    stableStringify(taxonomy.mappings) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'taxonomy-resolution-report.json'),
    stableStringify(taxonomy.report) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'taxonomy-resolution-report.md'),
    renderTaxonomyResolutionReportMd(taxonomy.report) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'taxonomy-collisions.json'),
    stableStringify(taxonomy.collisions) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'translation-inventory.json'),
    stableStringify(translation.inventory) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'translation-candidate-mapping.json'),
    stableStringify(translation.report) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'translation-resolution-report.json'),
    stableStringify(translation.report) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'translation-resolution-report.md'),
    renderTranslationResolutionReportMd(translation.report) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'translation-editorial-review.json'),
    stableStringify(translation.editorialReview) + '\n',
    'utf8',
  );

  // Stage 3E-1 readiness gate + exception registry (offline).
  await fs.writeFile(
    path.join(opts.outDir, 'migration-readiness.json'),
    stableStringify(readiness.report.records) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'migration-readiness-report.json'),
    stableStringify(readiness.report) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'migration-readiness-report.md'),
    renderMigrationReadinessReportMd(readiness.report) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'migration-exceptions.json'),
    stableStringify(readiness.registry) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'migration-exceptions-report.md'),
    renderMigrationExceptionsReportMd(readiness.registry) + '\n',
    'utf8',
  );

  const adjudicationErrorCount =
    adjudication.diagnostics.filter((d) => d.severity === 'error').length +
    bylineAdjudications.flatMap((v) => v.diagnostics).filter((d) => d.severity === 'error').length;
  return {
    plan,
    report,
    stage3a,
    mappingReport,
    byline,
    mediaInventory,
    taxonomy,
    translation,
    readiness,
    exitCode:
      report.diagnostics.some((d) => d.severity === 'error') || adjudicationErrorCount > 0 ? 1 : 0,
  };
}

function renderImportReport(report: any, plan: any): string {
  const t = report.totals;
  const err = report.diagnostics.filter((d: any) => d.severity === 'error').length;
  const warn = report.diagnostics.filter((d: any) => d.severity === 'warning').length;
  return [
    '# EmDash Import Plan Dry-Run Report',
    '',
    '## Totals',
    '',
    `- Discovered: ${t.discovered}`,
    `- Eligible (structurally valid payload): ${t.eligible}`,
    `- Eligible with unresolved fields: ${t.eligibleWithUnresolved}`,
    `- Eligible ready (no unresolved): ${t.eligibleReady}`,
    `- Excluded: ${t.excluded}`,
    `- Unsupported: ${t.unsupported}`,
    `- Posts eligible: ${t.postsEligible}`,
    `- Authors eligible: ${t.authorsEligible}`,
    `- Blocked by Stage 3A: ${t.blockedBySource}`,
    `- Unresolved field warnings: ${t.unresolvedFields}`,
    `- Translation candidates (unverified, not linked): ${t.translationCandidatesUnverified}`,
    `- Diagnostics: ${report.diagnostics.length} (errors: ${err}, warnings: ${warn})`,
    '',
    '## Eligibility semantics',
    '',
    '- `eligible` = payload structurally valid for verified EmDash contract (offline).',
    '- `eligibleWithUnresolved` = eligible but needs manual/external resolution (media IDs, byline IDs, taxonomy term slugs, slug/route verification, translation linking).',
    '- `importReady` is false for all records in this offline stage; no remote writes performed.',
    '- `excluded` = blocked/invalid in Stage 3A or invalid required mapping (e.g. byline slug).',
    '',
    '## Safety',
    '',
    '- Offline only. No network calls. No remote EmDash writes. No R2 uploads.',
    '- Blocked/invalid Stage 3A records excluded from import readiness.',
    '- No translation relationships auto-created.',
    '',
    '## Evidence',
    '',
    ...plan.target.evidence.map((e: string) => `- ${e}`),
    '',
  ].join('\n');
}
