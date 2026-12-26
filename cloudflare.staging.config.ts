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
