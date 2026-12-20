import { defineMiddleware } from 'astro:middleware';
import { parseHTML } from 'linkedom/worker';
import TurndownService from 'turndown';

const UNWANTED_SELECTORS = [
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
] as const;

export function convertHtmlToMarkdown(html: string): string {
  const { document } = parseHTML(html);
  const contentNode = document.querySelector('main') ?? document.body ?? document.documentElement;
  if (!contentNode) return '';

  UNWANTED_SELECTORS.forEach((selector) => {
    contentNode.querySelectorAll(selector).forEach((el) => el.remove());
  });

  const turndownService = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
  });

  return turndownService.turndown(contentNode.innerHTML || '');
}

export async function maybeMarkdownResponse(response: Response): Promise<Response> {
  const contentType = response.headers.get('content-type') || '';
  if (response.status !== 200 || !contentType.includes('text/html')) return response;

  // Clone the response so we can read the text without consuming the original body
  const html = await response.clone().text();
  const markdown = convertHtmlToMarkdown(html);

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
