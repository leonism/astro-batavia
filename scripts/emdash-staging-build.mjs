import { cp, readFile, rm, writeFile } from 'node:fs/promises';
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
    const redirectsPath = '.cloudflare/output/v1/workers/default/assets/_redirects';
    const redirects = await readFile(redirectsPath, 'utf8');
    const lines = redirects
      .replace(/(\d{3}!?)\s*(?=\/|https?:\/\/)/g, '$1\n')
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0);
    const normalized = [];
    const allowedStatuses = new Set(['200', '301', '302', '303', '307', '308']);

    for (const line of lines) {
      const [sourcePath, targetPath, rawStatus, ...extra] = line.trim().split(/\s+/);
      if (extra.length > 0 || !sourcePath || !targetPath) {
        throw new Error(`Invalid staging redirect rule: ${line}`);
      }

      if (
        sourcePath === 'https://www.astro-batavia.pages.dev/:splat' &&
        targetPath === 'https://astro-batavia.pages.dev/:splat'
      ) {
        continue;
      }

      if (
        sourcePath.startsWith('http://') ||
        sourcePath.startsWith('https://') ||
        targetPath.startsWith('http://') ||
        targetPath.startsWith('https://')
      ) {
        throw new Error(`Absolute redirect is not allowed in staging: ${line}`);
      }

      const status = rawStatus?.replace(/!$/, '');
      if (status && !allowedStatuses.has(status)) {
        throw new Error(`Unsupported staging redirect status "${status}": ${line}`);
      }

      normalized.push([sourcePath, targetPath, status].filter(Boolean).join(' '));
    }

    await writeFile(redirectsPath, `${normalized.join('\n')}\n`);
    console.log(
      `Normalized ${normalized.length} relative redirects for Workers assets; omitted ${lines.length - normalized.length} production-only rule(s).`,
    );
  }
} finally {
  for (const destination of createdFiles.reverse()) {
    await rm(destination, { force: true });
  }
}
