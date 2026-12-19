import { defineConfig, fontProviders } from 'astro/config';
import { fileURLToPath } from 'node:url';
import { remarkReadingTime } from './src/utils/remark-reading-time.mts';
import { SITE_URL } from './src/consts.ts';
import { unified } from '@astrojs/markdown-remark';
import { rehypeCodeBlock } from './src/utils/rehype-code-block.mts';
import mdx from '@astrojs/mdx';
import partytown from '@astrojs/partytown';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import emdashPocRoutes from './src/poc/emdash-poc-integration.mjs';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import emdash from 'emdash/astro';
import { d1, r2 } from '@emdash-cms/cloudflare';

// Stage 1 PoC config only. Do not use for production/static build.
export default defineConfig({
  output: 'server',
  adapter: cloudflare(),
  site: SITE_URL,
  trailingSlash: 'ignore',
  prefetch: { defaultStrategy: 'viewport' },
  experimental: { clientPrerender: true },
  fonts: [
    {
      provider: fontProviders.google(),
      name: 'Plus Jakarta Sans',
      cssVariable: '--font-plus-jakarta',
      display: 'swap',
      weights: [200, 300, 400, 500, 600, 700, 800],
      subsets: ['latin'],
      styles: ['normal', 'italic'],
    },
  ],
  integrations: [
    mdx(),
    sitemap({
      i18n: {
        defaultLocale: 'en',
        locales: { en: 'en-US', es: 'es-ES', ja: 'ja-JP' },
      },
    }),
    partytown({ config: { forward: ['dataLayer.push'], debug: false } }),
    react(),
    emdashPocRoutes(),
    emdash({
      database: d1({ binding: 'DB' }),
      storage: r2({ binding: 'MEDIA' }),
    }),
  ],
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'es', 'ja'],
    routing: { prefixDefaultLocale: true },
  },
  markdown: {
    shikiConfig: { themes: { light: 'github-dark', dark: 'github-dark' }, wrap: true },
    processor: unified({ remarkPlugins: [remarkReadingTime], rehypePlugins: [rehypeCodeBlock] }),
  },
  vite: {
    plugins: [tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  },
  server: { host: '0.0.0.0', port: 5000 },
});
