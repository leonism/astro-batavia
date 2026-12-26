import { defineConfig, fontProviders } from 'astro/config';
import { fileURLToPath } from 'node:url';
import { remarkReadingTime } from './src/utils/remark-reading-time.mts';
import { unified } from '@astrojs/markdown-remark';
import { rehypeCodeBlock } from './src/utils/rehype-code-block.mts';
import mdx from '@astrojs/mdx';
import partytown from '@astrojs/partytown';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import emdash from 'emdash/astro';
import { d1, r2 } from '@emdash-cms/cloudflare';

const STAGING_SITE_URL = 'https://astro-batavia-staging.gerryleonugroho.workers.dev';

// Staging-only server config. The existing static astro.config.mjs remains untouched.
export default defineConfig({
  output: 'server',
  adapter: cloudflare({ imageService: 'compile' }),
  site: STAGING_SITE_URL,
  trailingSlash: 'always',
  redirects: {
    '/en/search/': { destination: '/search/', status: 301 },
    '/en/blog/': { destination: '/blog/', status: 301 },
    '/en/services/': { destination: '/services/', status: 301 },
    '/en/about/': { destination: '/about/', status: 301 },
    '/en/contact/': { destination: '/contact/', status: 301 },
    '/en/terms/': { destination: '/terms/', status: 301 },
    '/en/privacy/': { destination: '/privacy/', status: 301 },
    '/en/cookies/': { destination: '/cookies/', status: 301 },
  },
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
    sitemap({ i18n: { defaultLocale: 'en', locales: { en: 'en-US', es: 'es-ES', ja: 'ja-JP' } } }),
    partytown({ config: { forward: ['dataLayer.push'], debug: false } }),
    react(),
    emdash({ database: d1({ binding: 'DB' }), storage: r2({ binding: 'MEDIA' }) }),
  ],
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'es', 'ja'],
    routing: { prefixDefaultLocale: false },
  },
  markdown: {
    shikiConfig: { themes: { light: 'github-dark', dark: 'github-dark' }, wrap: true },
    processor: unified({ remarkPlugins: [remarkReadingTime], rehypePlugins: [rehypeCodeBlock] }),
  },
  vite: {
    define: {
      'import.meta.env.EMDASH_WORKER': 'true',
      'import.meta.env.PUBLIC_SITE_URL': JSON.stringify(STAGING_SITE_URL),
    },
    plugins: [tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  },
  server: { host: '0.0.0.0', port: 5000 },
});
