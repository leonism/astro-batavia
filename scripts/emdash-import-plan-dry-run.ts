import path from 'node:path';
import { runImportPlanDryRun } from '../src/migration/import/run.js';

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1] ?? fallback;
}

async function main() {
  const rootDir = path.resolve(arg('root', process.cwd())!);
  const bylineAdjudicationPath = arg('byline-adjudication');
  const outDir = path.resolve(arg('out', path.join(rootDir, '.emdash/import-plan-dry-run'))!);
  const res = await runImportPlanDryRun({ rootDir, outDir, bylineAdjudicationPath });
  console.log(
    JSON.stringify({ ok: res.exitCode === 0, outDir, totals: res.report.totals }, null, 2),
  );
  if (res.exitCode !== 0) {
    console.error(
      `Import plan dry-run has blocking diagnostics: ${res.report.diagnostics.filter((d) => d.severity === 'error').length}`,
    );
  }
  process.exit(res.exitCode);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
