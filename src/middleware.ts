import { defineMiddleware } from 'astro:middleware';

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;

  // Handle /en/ to root.
  if (pathname === '/en' || pathname === '/en/') {
    return context.redirect('/', 301);
  }

  // The Worker runtime will use an EmDash-native Markdown endpoint in Stage 2C.
  // Keep the legacy HTML-to-Markdown transformer available to the Pages build only.
  if (!import.meta.env.EMDASH_WORKER && !context.isPrerendered) {
    const acceptHeader = context.request.headers.get('accept') || '';
    if (acceptHeader.includes('text/markdown')) {
      const response = await next();

      // Only process successful HTML responses.
      const contentType = response.headers.get('content-type') || '';
      if (response.status === 200 && contentType.includes('text/html')) {
        const html = await response.clone().text();
        const [{ default: TurndownService }, { JSDOM }] = await Promise.all([
          import('turndown'),
          import('jsdom'),
        ]);

        const turndownService = new TurndownService({
          headingStyle: 'atx',
          codeBlockStyle: 'fenced',
        });

        const dom = new JSDOM(html);
        const document = dom.window.document;

        let contentNode = document.querySelector('main');
        if (!contentNode) {
          contentNode = document.body;
        }

        const unwantedSelectors = [
          'nav',
          'footer',
          'script',
          'style',
          'noscript',
          '.no-print',
          '#cookie-banner',
          '[role="navigation"]',
          'aside',
          '.sr-only',
        ];
        unwantedSelectors.forEach((selector) => {
          contentNode?.querySelectorAll(selector).forEach((element: Element) => element.remove());
        });

        const markdown = turndownService.turndown(contentNode?.innerHTML || '');

        return new Response(markdown, {
          status: 200,
          headers: {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Cache-Control': response.headers.get('Cache-Control') || 'public, max-age=3600',
            Vary: 'Accept',
          },
        });
      }

      return response;
    }
  }

  const response = await next();
  if (import.meta.env.EMDASH_WORKER) {
    const headers = new Headers(response.headers);
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
  return response;
});
