import fs from 'node:fs/promises';
import path from 'node:path';
import { discoverSources } from './discover.js';
import { normalizeDocument } from './normalize.js';
import { buildManifest, buildReport, buildTranslationCandidates, collectMedia } from './analyze.js';
import { buildMediaInventory, renderMediaInventoryReportMd } from './media.js';
import { buildTaxonomyResolution, renderTaxonomyResolutionReportMd } from './taxonomy.js';
import { buildTranslationResolution, renderTranslationResolutionReportMd } from './translation.js';
import { buildImportPlan } from './import/adapter.js';
import { buildBylineResolution } from './import/byline.js';
import {
  loadBylineAdjudicationFile,
  validateBylineAdjudications,
  renderBylineAdjudicationMd,
  serializeBylineAdjudication,
} from './import/byline-adjudication.js';
import {
  buildMigrationReadiness,
  renderMigrationExceptionsReportMd,
  renderMigrationReadinessReportMd,
} from './readiness.js';
import type {
  MigrationManifest,
  MigrationReport,
  NormalizedAuthor,
  NormalizedPost,
} from './types.js';
import { stableStringify } from './utils.js';

export interface RunOptions {
  rootDir: string;
  outDir: string;
  blogDir?: string;
  authorsDir?: string;
  bylineAdjudicationPath?: string;
}

export interface RunResult {
  manifest: MigrationManifest;
  report: MigrationReport;
  mediaInventory: ReturnType<typeof buildMediaInventory>;
  taxonomy: ReturnType<typeof buildTaxonomyResolution>;
  translation: ReturnType<typeof buildTranslationResolution>;
  readiness: ReturnType<typeof buildMigrationReadiness>;
  exitCode: number;
}

export async function runMigrationDryRun(opts: RunOptions): Promise<RunResult> {
  const { documents, diagnostics: discoveryDiagnostics } = await discoverSources({
    rootDir: opts.rootDir,
    blogDir: opts.blogDir,
    authorsDir: opts.authorsDir,
  });

  const normalized = documents.map((source) => {
    const r = normalizeDocument(source);
    // attach discovery diagnostics for this file
    const extra = discoveryDiagnostics.filter((d) => d.sourcePath === source.relativePath);
    const diagnostics = [...extra, ...r.diagnostics];
    const blocked = r.blocked || diagnostics.some((d) => d.severity === 'error');
    return { source, normalized: r.document, diagnostics, blocked };
  });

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
  // explicit collision diagnostics: never silent overwrite
  for (const cand of translationCandidates) {
    for (const c of cand.collisions) {
      const diag = {
        sourcePath: c.dropped.sourcePath,
        locale: c.locale,
        slug: c.dropped.slug,
        construct: 'translation-collision',
        severity: 'error' as const,
        reason: `Translation candidate collision for key "${cand.key}" locale ${c.locale}; kept ${c.kept.sourcePath} (${c.kept.sourceId}), conflicted ${c.dropped.sourcePath} (${c.dropped.sourceId})`,
        remediation: 'Review candidate grouping manually; do not auto-link translations.',
      };
      const entry = normalized.find((n) => n.normalized?.sourcePath === c.dropped.sourcePath);
      if (entry) {
        entry.diagnostics.push(diag);
        entry.blocked = true;
      }
    }
  }
  // Stage 3D-4: explicit unresolved translation candidate diagnostics (no auto-linking).
  for (const d of translation.diagnostics) {
    const entry = normalized.find((n) => n.normalized?.sourcePath === d.sourcePath);
    if (entry) entry.diagnostics.push(d);
  }
  const manifest = buildManifest(normalized);
  const report = buildReport({
    sources: documents,
    normalized,
    manifest,
    media,
    translationCandidates,
    authors,
  });

  await fs.mkdir(opts.outDir, { recursive: true });
  await fs.writeFile(
    path.join(opts.outDir, 'migration-manifest.json'),
    stableStringify(manifest) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'migration-media.json'),
    stableStringify(report.media) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'migration-translation-candidates.json'),
    stableStringify(report.translationCandidates) + '\n',
    'utf8',
  );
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
  // Stage 3D-4 taxonomy/translation resolution artifacts (deterministic, offline).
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

  // Stage 3E-1 adjudication (fail-closed): load/validate before final report artifacts.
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
  const adjudicationLoadDiagnostics = [...adjudication.diagnostics];
  // Validation diagnostics are already incorporated via byline resolution/report.
  // Keep load/parse diagnostics in migration report artifacts (once).
  const adjudicationValidationDiagnostics = bylineAdjudications.flatMap((v) => v.diagnostics);
  const adjudicationReportDiagnostics = [
    ...adjudicationLoadDiagnostics,
    ...adjudicationValidationDiagnostics,
  ];
  if (adjudicationReportDiagnostics.length > 0) {
    report.diagnostics.push(...adjudicationReportDiagnostics);
    report.totals.errors += adjudicationReportDiagnostics.filter(
      (d) => d.severity === 'error',
    ).length;
  }
  const adjudicationAllDiagnostics = adjudicationReportDiagnostics;

  // Write migration report artifacts after adjudication diagnostics are incorporated.
  await fs.writeFile(
    path.join(opts.outDir, 'migration-report.json'),
    stableStringify(report) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'migration-diagnostics.json'),
    stableStringify(report.diagnostics) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(opts.outDir, 'migration-report.md'),
    renderMarkdownReport(report) + '\n',
    'utf8',
  );

  const {
    plan,
    report: importReport,
    byline,
    mediaImpact,
  } = buildImportPlan({
    manifest,
    posts,
    authors,
    reportTranslationCandidatesCount: translationCandidates.length,
    mediaInventory: mediaInventory.inventory,
    taxonomy,
    bylineAdjudications,
  });
  // Propagate adjudication load/parse diagnostics into import report once before readiness.
  // Validation diagnostics are already in byline report; avoid duplicate append.
  if (adjudicationLoadDiagnostics.length > 0) {
    importReport.diagnostics.push(...adjudicationLoadDiagnostics);
  }
  mediaInventory.report.importPlanImpact = mediaImpact;
  const readiness = buildMigrationReadiness({
    importPlan: plan,
    importReport,
    byline: byline.report,
    taxonomy: taxonomy.report,
    translation: translation.report,
    media: mediaInventory.report,
  });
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

  const adjudicationErrorCount = adjudicationAllDiagnostics.filter(
    (d) => d.severity === 'error',
  ).length;
  const exitCode =
    report.totals.invalid > 0 || report.totals.blocked > 0 || adjudicationErrorCount > 0 ? 1 : 0;
  return { manifest, report, mediaInventory, taxonomy, translation, readiness, exitCode };
}

function renderMarkdownReport(report: MigrationReport): string {
  const t = report.totals;
  const lines = [
    '# EmDash Migration Dry-Run Report',
    '',
    '## Totals',
    '',
    `- Discovered: ${t.discovered}`,
    `- Valid: ${t.valid}`,
    `- Invalid: ${t.invalid}`,
    `- Converted: ${t.converted}`,
    `- Blocked: ${t.blocked}`,
    `- Validation errors: ${t.validationErrors}`,
    `- Conversion/unsupported errors: ${t.conversionErrors}`,
    `- Unsupported constructs (errors): ${t.unsupportedConstructs}`,
    `- Missing author references: ${t.missingAuthorReferences}`,
    `- Duplicate identifiers: ${t.duplicateIdentifiers}`,
    `- Translation candidates: ${t.translationCandidates}`,
    `- Missing translation variants: ${t.missingTranslationVariants}`,
    `- Media references: ${t.mediaReferences}`,
    `- Warnings: ${t.warnings}`,
    `- Errors: ${t.errors}`,
    '',
    '## By locale',
    '',
    ...Object.entries(t.byLocale)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([k, v]) => `- ${k}: ${v}`),
    '',
    '## By format',
    '',
    ...Object.entries(t.byFormat)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([k, v]) => `- ${k}: ${v}`),
    '',
    '## Blocking/invalid documents',
    '',
    ...(report.documents
      .filter((d) => d.validationStatus === 'invalid' || d.conversionStatus === 'blocked')
      .map(
        (d) =>
          `- ${d.sourcePath} (${d.contentType}, ${d.locale ?? 'n/a'}, ${d.slug}) [${d.validationStatus}/${d.conversionStatus}] diagnostics=${d.diagnosticsCount}`,
      ) || ['- none']),
    '',
    '## Notes',
    '',
    '- Translation candidates require human verification; no relationships auto-created.',
    '- Media was inventoried only; no uploads performed.',
    '- No remote EmDash writes performed.',
  ];
  return lines.join('\n');
}
