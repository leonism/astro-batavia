import { defineMiddleware } from 'astro:middleware';
import TurndownService from 'turndown';

type JsdomModule = typeof import('jsdom');

/**
 * jsdom pulls in tr46, which does a CommonJS `require("punycode/")`. That
 * cannot be resolved in the Cloudflare Worker runtime, so a static import
 * breaks every request. Load it on demand; callers decide failure behavior.
 */
export async function loadJsdom(): Promise<JsdomModule | null> {
  try {
    return await import('jsdom');
  } catch {
    return null;
  }
}

export async function convertHtmlToMarkdown(
  html: string,
  load: () => Promise<JsdomModule | null> = loadJsdom,
): Promise<string | null> {
  const jsdom = await load();
  if (!jsdom) return null;

  const turndownService = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
  });

  const dom = new jsdom.JSDOM(html);
  const document = dom.window.document;

  // Extract content for markdown
  let contentNode: Element | null = document.querySelector('main');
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

  return turndownService.turndown(contentNode?.innerHTML || '');
}

export function markdownUnavailableResponse(): Response {
  return new Response('Markdown content negotiation is unavailable in this runtime.', {
    status: 501,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      Vary: 'Accept',
      'Cache-Control': 'no-store',
    },
  });
}

export async function maybeMarkdownResponse(
  response: Response,
  load: () => Promise<JsdomModule | null> = loadJsdom,
): Promise<Response> {
  const contentType = response.headers.get('content-type') || '';
  if (response.status !== 200 || !contentType.includes('text/html')) return response;

  // Clone the response so we can read the text without consuming the original body
  const html = await response.clone().text();
  const markdown = await convertHtmlToMarkdown(html, load);
  if (markdown === null) {
    console.warn('[middleware] markdown negotiation unavailable: jsdom could not be loaded');
    return markdownUnavailableResponse();
  }

  return new Response(markdown, {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': response.headers.get('Cache-Control') || 'public, max-age=3600',
      Vary: 'Accept', // Tell caches that the response depends on the Accept header
    },
  });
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
      return maybeMarkdownResponse(response);
    }
  }

  return next();
});
