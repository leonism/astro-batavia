import { bindings, defineConfig, exports, triggers } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'astro-batavia-emdash-poc',
    compatibilityDate: '2026-02-24',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint: './src/worker.ts',
    triggers: [
      triggers.scheduled({
        schedule: '* * * * *',
      }),
    ],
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
