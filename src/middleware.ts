import { defineMiddleware } from 'astro:middleware';
import TurndownService from 'turndown';

/**
 * jsdom pulls in tr46, which does a CommonJS `require("punycode/")`. That
 * cannot be resolved in the Cloudflare Worker runtime, so a static import
 * breaks every request. Load it on demand and fall back to HTML when the
 * runtime cannot provide it.
 */
async function loadJsdom(): Promise<typeof import('jsdom') | null> {
  try {
    return await import('jsdom');
  } catch (error) {
    console.warn('[middleware] jsdom unavailable, serving HTML instead of markdown:', error);
    return null;
  }
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;

  // Handle /en/ to root
  if (pathname === '/en' || pathname === '/en/') {
    return context.redirect('/', 301);
  }

  // Check if agent is requesting markdown
  // Avoid header access on prerendered routes to fix Astro 6.4 warnings
  if (!context.isPrerendered) {
    const acceptHeader = context.request.headers.get('accept') || '';
    if (acceptHeader.includes('text/markdown')) {
      const response = await next();

      // Only process successful HTML responses
      const contentType = response.headers.get('content-type') || '';
      if (response.status === 200 && contentType.includes('text/html')) {
        // Clone the response so we can read the text without consuming the original body
        const html = await response.clone().text();

        const jsdom = await loadJsdom();
        if (!jsdom) return response;

        const turndownService = new TurndownService({
          headingStyle: 'atx',
          codeBlockStyle: 'fenced',
        });

        const dom = new jsdom.JSDOM(html);
        const document = dom.window.document;

        // Extract content for markdown
        let contentNode = document.querySelector('main');
        if (!contentNode) {
          contentNode = document.body;
        }

        // Cleanup unwanted elements to keep the markdown clean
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
          '.sr-only', // Skip screen reader only content
        ];
        unwantedSelectors.forEach((selector) => {
          contentNode?.querySelectorAll(selector).forEach((el: Element) => el.remove());
        });

        const markdown = turndownService.turndown(contentNode?.innerHTML || '');

        return new Response(markdown, {
          status: 200,
          headers: {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Cache-Control': response.headers.get('Cache-Control') || 'public, max-age=3600',
            Vary: 'Accept', // Tell caches that the response depends on the Accept header
          },
        });
      }

      return response;
    }
  }

  return next();
});
