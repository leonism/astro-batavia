import { cp, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const temporaryConfig = 'cloudflare.config.ts';
let createdConfig = false;
try {
  await cp('cloudflare.staging.config.ts', temporaryConfig, { errorOnExist: true });
  createdConfig = true;
  const result = spawnSync('cf', ['deploy', '--prebuilt', '--force'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
} finally {
  if (createdConfig) await rm(temporaryConfig, { force: true });
}
