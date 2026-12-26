import { cp, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const temporaryFiles = [
  ['src/emdash/live.config.ts', 'src/live.config.ts'],
  ['cloudflare.staging.config.ts', 'cloudflare.config.ts'],
];
const createdFiles = [];

try {
  for (const [source, destination] of temporaryFiles) {
    await cp(source, destination, { errorOnExist: true });
    createdFiles.push(destination);
  }
  const result = spawnSync('astro', ['build', '--config', 'astro.emdash.config.mjs'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
  } else {
    const assetsDir = '.cloudflare/output/v1/workers/default/assets';
    await rm(`${assetsDir}/_redirects`, { force: true });
    await writeFile(`${assetsDir}/robots.txt`, 'User-agent: *\nDisallow: /\n', 'utf8');
    await Promise.all(
      ['.br', '.gz', '.zst'].map((suffix) =>
        rm(`${assetsDir}/robots.txt${suffix}`, { force: true }),
      ),
    );
    console.log(
      'Omitted Pages-only redirects and replaced robots.txt with a staging-wide disallow rule.',
    );
  }
} finally {
  for (const destination of createdFiles.reverse()) {
    await rm(destination, { force: true });
  }
}
