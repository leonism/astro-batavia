import { bindings, defineConfig, exports } from 'cf/config';

// Staging-only. Never use these bindings for production.
export default defineConfig({
  worker: {
    name: 'astro-batavia-staging',
    compatibilityDate: '2026-12-26',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint: './src/worker.ts',
    env: {
      DB: bindings.d1({ name: 'astro-batavia-staging' }),
      MEDIA: bindings.r2({ name: 'astro-batavia-staging-media' }),
      SESSION: bindings.kv({ id: '6c106e69ecde4e2498a25f8bef85e25f' }),
      EMDASH_ENCRYPTION_KEY: bindings.secretsStoreSecret({
        storeId: '7130ec9a18b646c4a447c1b937f3ec67',
        secretName: 'ASTRO_BATAVIA_STAGING_EMDASH_ENCRYPTION_KEY',
      }),
      EMDASH_ROOMS: bindings.durableObject({
        worker: 'astro-batavia-staging',
        exportName: 'EmDashRoom',
      }),
    },
    exports: {
      EmDashRoom: exports.durableObject({ storage: 'sqlite' }),
    },
  },
});
