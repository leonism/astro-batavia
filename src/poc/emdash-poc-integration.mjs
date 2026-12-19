export default function emdashPocRoutes() {
  return {
    name: 'emdash-poc-routes',
    hooks: {
      'astro:config:setup'({ injectRoute }) {
        injectRoute({
          pattern: '/poc',
          entrypoint: './src/poc/pages/index.astro',
          prerender: false,
        });
        injectRoute({
          pattern: '/poc/page/[slug]',
          entrypoint: './src/poc/pages/page.astro',
          prerender: false,
        });
      },
    },
  };
}
