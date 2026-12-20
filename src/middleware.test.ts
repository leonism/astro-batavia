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
<nav>Nav <a href="/nav">skip</a></nav>
<main>
  <h1>Hello</h1>
  <p>World <a href="/x">link</a></p>
  <ul><li>One</li><li>Two</li></ul>
  <pre><code class="language-js">const x = 1;</code></pre>
  <aside>Side</aside>
  <div class="sr-only">Hidden</div>
  <script>console.log('nope')</script>
  <style>body{}</style>
</main>
<footer>Foot</footer>
</body></html>`;

let convertHtmlToMarkdown: typeof import('./middleware').convertHtmlToMarkdown;
let maybeMarkdownResponse: typeof import('./middleware').maybeMarkdownResponse;
let onRequest: typeof import('./middleware').onRequest;

beforeAll(async () => {
  const mod = await import('./middleware');
  convertHtmlToMarkdown = mod.convertHtmlToMarkdown;
  maybeMarkdownResponse = mod.maybeMarkdownResponse;
  onRequest = mod.onRequest;
});

describe('convertHtmlToMarkdown', () => {
  it('extracts main content and strips unwanted elements', () => {
    const md = convertHtmlToMarkdown(htmlDoc);
    expect(md).toContain('# Hello');
    expect(md).toContain('World [link](/x)');
    expect(md).not.toContain('Nav');
    expect(md).not.toContain('Foot');
    expect(md).not.toContain('Side');
    expect(md).not.toContain('Hidden');
    expect(md).not.toContain("console.log('nope')");
    expect(md).not.toContain('body{}');
  });

  it('preserves headings, paragraphs, links, lists, and fenced code blocks', () => {
    const md = convertHtmlToMarkdown(htmlDoc);
    expect(md).toMatch(/^# Hello/m);
    expect(md).toContain('[link](/x)');
    expect(md).toMatch(/[*-]\s+One/);
    expect(md).toMatch(/[*-]\s+Two/);
    expect(md).toContain('```');
    expect(md).toContain('const x = 1;');
  });

  it('falls back to body when main is missing', () => {
    const md = convertHtmlToMarkdown('<html><body><h2>Only body</h2><p>Text</p></body></html>');
    expect(md).toContain('## Only body');
    expect(md).toContain('Text');
  });

  it('uses the worker-compatible DOM parser (linkedom/worker) and handles empty documents', async () => {
    const source = await import('node:fs/promises').then((fs) =>
      fs.readFile(new URL('./middleware.ts', import.meta.url), 'utf8'),
    );
    expect(source).toContain("from 'linkedom/worker'");
    expect(source).not.toContain("from 'jsdom'");

    expect(convertHtmlToMarkdown('')).toBe('');
    expect(convertHtmlToMarkdown('<html><body></body></html>')).toBe('');
  });
});

describe('maybeMarkdownResponse', () => {
  it('returns markdown response for HTML input', async () => {
    const htmlResponse = new Response(htmlDoc, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=60',
      },
    });
    const res = await maybeMarkdownResponse(htmlResponse);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(res.headers.get('vary')).toBe('Accept');
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    const body = await res.text();
    expect(body).toContain('# Hello');
    expect(body).not.toContain('<main>');
  });

  it('leaves non-HTML responses unchanged', async () => {
    const json = new Response('{"ok":true}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    const res = await maybeMarkdownResponse(json);
    expect(res.headers.get('content-type')).toContain('application/json');
    await expect(res.text()).resolves.toBe('{"ok":true}');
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

  it('returns markdown when markdown is requested', async () => {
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
    const body = await res.text();
    expect(body).toContain('# Hello');
    expect(body).toContain('World [link](/x)');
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
