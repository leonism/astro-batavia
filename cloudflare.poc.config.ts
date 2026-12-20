import { bindings, defineConfig, exports } from 'cf/config';

/**
 * Stage 1 PoC-only Cloudflare config.
 * Isolated names/bindings only. Do NOT use for production.
 *
 * Cron trigger omitted intentionally for PoC: EmDash docs note cron runs scheduled
 * publishing/plugin tasks/backups/maintenance, but no production deployment or
 * scheduled-publishing validation is part of Stage 1. Reintroduce with a justified
 * schedule only when Stage 2 validates it on isolated staging.
 */
export default defineConfig({
  worker: {
    name: 'astro-batavia-emdash-poc',
    compatibilityDate: '2026-02-24',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint: './src/worker.ts',
    env: {
      DB: bindings.d1({
        name: 'astro-batavia-emdash-poc',
      }),
      MEDIA: bindings.r2({
        name: 'astro-batavia-emdash-poc-media',
      }),
      EMDASH_ROOMS: bindings.durableObject({
        worker: 'astro-batavia-emdash-poc',
        exportName: 'EmDashRoom',
      }),
    },
    exports: {
      EmDashRoom: exports.durableObject({
        storage: 'sqlite',
      }),
    },
  },
});
