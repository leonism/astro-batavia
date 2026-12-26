import path from 'node:path';
import { runMigrationDryRun } from '../src/migration/run.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  return process.argv[i + 1];
}

async function main() {
  const rootDir = path.resolve(arg('root') ?? process.cwd());
  const bylineAdjudicationPath = arg('byline-adjudication');
  const outDir = path.resolve(arg('out') ?? path.join(rootDir, '.emdash/migration-dry-run'));
  const result = await runMigrationDryRun({ rootDir, outDir, bylineAdjudicationPath });

  const t = result.report.totals;
  console.log(JSON.stringify({ ok: result.exitCode === 0, outDir, totals: t }, null, 2));
  if (result.exitCode !== 0) {
    console.error(`Migration dry-run blocked: invalid=${t.invalid} blocked=${t.blocked}`);
  }
  process.exit(result.exitCode);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
