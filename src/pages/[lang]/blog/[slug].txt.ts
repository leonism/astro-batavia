import type { APIRoute, GetStaticPaths } from 'astro';
import { BlogService } from '@/services/BlogService';
import { SITE_TITLE, SITE_URL } from '@/consts';

export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await BlogService.getAllPosts();
  return posts.map((post) => {
    const [lang, ...slugParts] = post.id.replace(/\.mdx?$/, '').split('/');
    const slug = slugParts[0] === 'blog' ? slugParts.slice(1).join('/') : slugParts.join('/');
    return { params: { lang, slug }, props: { post } };
  });
};

export const GET: APIRoute = async ({ props, params }) => {
  const { post } = props as { post: any };
  const fm = post.data ?? {};
  const lang = (params.lang as string) || 'en';
  const body = typeof post.body === 'string' ? post.body : '';
  const text = [
    `Title: ${fm.title ?? ''}`,
    `Site: ${SITE_TITLE} (${SITE_URL})`,
    `Language: ${lang}`,
    `Author: ${fm.author ?? ''}`,
    `Published: ${fm.pubDate ? new Date(fm.pubDate).toISOString().slice(0, 10) : ''}`,
    fm.editDate ? `Updated: ${new Date(fm.editDate).toISOString().slice(0, 10)}` : '',
    Array.isArray(fm.tags) && fm.tags.length ? `Tags: ${fm.tags.join(', ')}` : '',
    `Description: ${fm.description ?? ''}`,
    '',
    body,
    '',
  ].filter(Boolean).join('\n');

  return new Response(text, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
};
