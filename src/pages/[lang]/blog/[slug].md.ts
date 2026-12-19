import type { APIRoute, GetStaticPaths } from 'astro';
import { BlogService } from '@/services/BlogService';

export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await BlogService.getAllPosts();
  return posts.map((post) => {
    const [lang, ...slugParts] = post.id.replace(/\.mdx?$/, '').split('/');
    const slug = slugParts[0] === 'blog' ? slugParts.slice(1).join('/') : slugParts.join('/');
    return { params: { lang, slug }, props: { post } };
  });
};

export const GET: APIRoute = async ({ props }) => {
  const { post } = props as { post: any };
  const fm = post.data ?? {};
  const lines = [
    `# ${fm.title ?? ''}`,
    '',
    fm.description ? `> ${fm.description}` : '',
    '',
    `- Author: ${fm.author ?? ''}`,
    `- Published: ${fm.pubDate ? new Date(fm.pubDate).toISOString().slice(0, 10) : ''}`,
    fm.editDate ? `- Updated: ${new Date(fm.editDate).toISOString().slice(0, 10)}` : '',
    Array.isArray(fm.tags) && fm.tags.length ? `- Tags: ${fm.tags.join(', ')}` : '',
    '',
    '---',
    '',
    typeof post.body === 'string' ? post.body : '',
    '',
  ].filter((l) => l !== false);

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
    },
  });
};
