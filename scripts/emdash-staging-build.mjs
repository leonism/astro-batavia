import { cp, rm } from 'node:fs/promises';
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
  if (result.status !== 0) process.exitCode = result.status ?? 1;
} finally {
  for (const destination of createdFiles.reverse()) {
    await rm(destination, { force: true });
  }
}
