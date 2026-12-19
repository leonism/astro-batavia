import type { APIRoute, GetStaticPaths } from 'astro';
import { BlogService } from '@/services/BlogService';
import { LOCALES, SITE_TITLE, SITE_URL } from '@/consts';
import { slugifyTag } from '@/i18n/utils';

export const getStaticPaths: GetStaticPaths = async () => {
  const languages = Object.keys(LOCALES);
  const paths: any[] = [];
  for (const lang of languages) {
    const posts = await BlogService.getPostsByLocale(lang);
    const names = Array.from(new Set(posts.map((p) => p.data.author).filter(Boolean) as string[]));
    for (const name of names) {
      const slug = slugifyTag(name);
      if (slug) paths.push({ params: { lang, page: slug }, props: { authorName: name } });
    }
  }
  return paths;
};

export const GET: APIRoute = async ({ props, params }) => {
  const authorName = (props as any).authorName as string;
  const lang = (params.lang as string) || 'en';
  const details = await BlogService.getAuthorDetails(authorName);
  const posts = await BlogService.getPostsByAuthor(lang, authorName);
  const lines = [
    `Name: ${authorName}`,
    `Site: ${SITE_TITLE} (${SITE_URL})`,
    `Language: ${lang}`,
    details?.data.role ? `Role: ${details.data.role}` : '',
    details?.data.bio ? `Bio: ${details.data.bio}` : '',
    `Posts: ${posts.length}`,
    '',
    ...posts.map((p) => `- ${p.data.title}: ${p.data.description ?? ''}`),
    '',
  ].filter(Boolean);
  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
