import { cp, rm } from 'node:fs/promises';

const temporaryFiles = [
  ['src/emdash/live.config.ts', 'src/live.config.ts'],
  ['cloudflare.staging.config.ts', 'cloudflare.config.ts'],
];

try {
  for (const [source, destination] of temporaryFiles) {
    await cp(source, destination, { errorOnExist: true });
  }
  const { spawnSync } = await import('node:child_process');
  const result = spawnSync('astro', ['build', '--config', 'astro.emdash.config.mjs'], {
    stdio: 'inherit',
    shell: true,
  });
  if (result.status !== 0) process.exitCode = result.status ?? 1;
} finally {
  for (const [, destination] of temporaryFiles.reverse()) {
    await rm(destination, { force: true });
  }
}
