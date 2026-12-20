import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('astro:middleware', () => ({
  defineMiddleware: (fn: unknown) => fn,
}));

type MiddlewareContext = {
  url: URL;
  isPrerendered: boolean;
  request: Request;
  redirect: (path: string, status?: number) => Response;
};

function makeContext(options: {
  url?: string;
  accept?: string;
  isPrerendered?: boolean;
}): MiddlewareContext {
  const headers = new Headers();
  if (options.accept) headers.set('accept', options.accept);
  return {
    url: new URL(options.url ?? 'https://example.test/en/blog/post'),
    isPrerendered: options.isPrerendered ?? false,
    request: new Request('https://example.test/en/blog/post', { headers }),
    redirect: (path: string, status = 302) =>
      new Response(null, { status, headers: { location: path } }),
  };
}

const htmlDoc = `<!doctype html><html><body>
<nav>Nav</nav>
<main>
  <h1>Hello</h1>
  <p>World</p>
  <aside>Side</aside>
  <div class="sr-only">Hidden</div>
</main>
<footer>Foot</footer>
</body></html>`;

let convertHtmlToMarkdown: typeof import('./middleware').convertHtmlToMarkdown;
let markdownUnavailableResponse: typeof import('./middleware').markdownUnavailableResponse;
let maybeMarkdownResponse: typeof import('./middleware').maybeMarkdownResponse;
let onRequest: typeof import('./middleware').onRequest;

beforeAll(async () => {
  const mod = await import('./middleware');
  convertHtmlToMarkdown = mod.convertHtmlToMarkdown;
  markdownUnavailableResponse = mod.markdownUnavailableResponse;
  maybeMarkdownResponse = mod.maybeMarkdownResponse;
  onRequest = mod.onRequest;
});

describe('convertHtmlToMarkdown', () => {
  it('converts main content and strips unwanted elements', { timeout: 30000 }, async () => {
    const md = await convertHtmlToMarkdown(htmlDoc);
    expect(md).not.toBeNull();
    expect(md).toContain('# Hello');
    expect(md).toContain('World');
    expect(md).not.toContain('Nav');
    expect(md).not.toContain('Foot');
    expect(md).not.toContain('Side');
    expect(md).not.toContain('Hidden');
  });

  it('returns null when DOM parser is unavailable', async () => {
    const md = await convertHtmlToMarkdown(htmlDoc, async () => null);
    expect(md).toBeNull();
  });
});

describe('markdownUnavailableResponse', () => {
  it('is explicit and does not claim markdown/html success', async () => {
    const res = markdownUnavailableResponse();
    expect(res.status).toBe(501);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(res.headers.get('vary')).toBe('Accept');
    await expect(res.text()).resolves.toContain('unavailable');
  });
});

describe('maybeMarkdownResponse', () => {
  it('returns explicit 501 when converter is unavailable (no silent HTML fallback)', async () => {
    const htmlResponse = new Response(htmlDoc, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    const res = await maybeMarkdownResponse(htmlResponse, async () => null);
    expect(res.status).toBe(501);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(res.headers.get('content-type')).not.toContain('text/markdown');
    const body = await res.text();
    expect(body).not.toContain('<main>');
    expect(body).toContain('unavailable');
  });
});

describe('onRequest markdown negotiation', () => {
  it('passes through HTML when markdown is not requested', async () => {
    const context = makeContext({ accept: 'text/html' });
    const next = vi.fn(
      async () =>
        new Response('<main><h1>Hi</h1></main>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
    );

    const res = await (onRequest as any)(context, next);
    expect(next).toHaveBeenCalledOnce();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    await expect(res.text()).resolves.toContain('<h1>Hi</h1>');
  });

  it('returns markdown when markdown is requested and converter is available', async () => {
    const context = makeContext({ accept: 'text/markdown' });
    const next = vi.fn(
      async () =>
        new Response(htmlDoc, {
          status: 200,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'public, max-age=60',
          },
        }),
    );

    const res = await (onRequest as any)(context, next);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(res.headers.get('vary')).toBe('Accept');
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    const body = await res.text();
    expect(body).toContain('# Hello');
    expect(body).toContain('World');
    expect(body).not.toContain('Nav');
    expect(body).not.toContain('<main>');
  });

  it('does not negotiate markdown on prerendered routes', async () => {
    const context = makeContext({ accept: 'text/markdown', isPrerendered: true });
    const next = vi.fn(
      async () =>
        new Response(htmlDoc, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
    );

    const res = await (onRequest as any)(context, next);
    expect(res.headers.get('content-type')).toContain('text/html');
  });

  it('leaves non-HTML successful responses alone', async () => {
    const context = makeContext({ accept: 'text/markdown' });
    const next = vi.fn(
      async () =>
        new Response('{"ok":true}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );

    const res = await (onRequest as any)(context, next);
    expect(res.headers.get('content-type')).toContain('application/json');
    await expect(res.text()).resolves.toBe('{"ok":true}');
  });

  it('redirects /en to /', async () => {
    const context = makeContext({ url: 'https://example.test/en/', accept: 'text/html' });
    const next = vi.fn(async () => new Response('ok'));

    const res = await (onRequest as any)(context, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('/');
  });
});
