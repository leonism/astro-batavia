# EmDash Stage 2B: Isolated Staging Runtime

## Scope and safety

This stage adds a separate Astro server build configuration and Cloudflare Worker configuration for staging. The existing static Astro configuration remains the default and is not changed. The staging Worker is named `astro-batavia-staging`, uses the dedicated D1 database `astro-batavia-staging` and R2 bucket `astro-batavia-staging-media`, and is not connected to production resources.

No production deployment, DNS change, production secret, or production data operation is part of this stage.

## Resources provisioned

- D1: `astro-batavia-staging` (APAC)
- R2: `astro-batavia-staging-media` (APAC, Standard)
- Worker: `astro-batavia-staging` (deployment pending runtime validation)
- `EMDASH_ENCRYPTION_KEY`: generated as a 32-byte EmDash v1 key and stored in Cloudflare Secrets Store as `ASTRO_BATAVIA_STAGING_EMDASH_ENCRYPTION_KEY`; the Worker config binds it at runtime.
- Astro image processing uses compile-time transforms with runtime passthrough, so no Cloudflare Images binding is required. EmDash admin authentication uses Astro sessions backed by the dedicated `astro-batavia-staging-session` KV namespace, explicitly bound as `SESSION`.
- The staging build omits the Pages-only `_redirects` asset and uses Astro SSR to enforce canonical trailing slashes and the configured legacy aliases. The source `public/_redirects` file remains unchanged for the existing Pages deployment, including its production-only hostname redirect.
- Legacy HTML-to-Markdown negotiation is disabled in the Worker build because its `jsdom`/`turndown` dependencies require Node globals. The existing Pages build retains it; Stage 2C will provide the EmDash-native Markdown endpoint.

## Build and deploy

- `npm run build:emdash` temporarily materializes the EmDash live collection config and Cloudflare config, runs the server build, then removes both temporary files.
- `npm run deploy:emdash:staging` temporarily materializes the staging Cloudflare config and runs `cf deploy --prebuilt`, then removes the temporary config.
- Deployment requires an authenticated Cloudflare CLI session and staging secrets to be configured first.
- The CI workflow validates builds only. It does not deploy or access Cloudflare credentials.

## Current limitations

- The existing public pages still use file-backed Astro collections. Live EmDash content repository integration and route parity are subsequent stages.
- Portable Text, custom blocks, locale workflows, author profile model, and import mapping remain separate acceptance gates.
- The full EmDash admin UI and remote D1/R2/DO behavior must be verified against the real staging Worker before staging import.
- The staging encryption key is held in Cloudflare Secrets Store, separate from D1. Before storing any plugin credentials in EmDash, create and verify an independent off-account backup of the key. D1 backups alone cannot recover encrypted plugin settings.
- No content has been imported into D1 or uploaded to R2.
