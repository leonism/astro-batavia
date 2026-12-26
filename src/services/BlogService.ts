import { getCollection, type CollectionEntry } from 'astro:content';
import { slugifyTag } from '@/i18n/utils';
import { LOCALES } from '@/consts';
import type { LocaleKey } from '@/consts';

/**
 * Service for handling blog post logic and data fetching.
 * Extracts business logic from Astro components to ensure Clean Architecture.
 */
export class BlogService {
  /**
   * Retrieves the latest blog posts for a specific language.
   * Filters out drafts and sorts by publication date.
   *
   * @param {string} lang - The language code (e.g., 'en', 'es', 'ja').
   * @param {number} limit - The maximum number of posts to return.
   * @returns {Promise<CollectionEntry<'blog'>[]>} A promise that resolves to an array of blog post entries.
   */
  static async getLatestPosts(lang: string, limit: number): Promise<CollectionEntry<'blog'>[]> {
    const allPosts = await getCollection(
      'blog',
      (post) => post.id.startsWith(`${lang}/`) && !post.data.draft,
    );
    const sortedPosts = allPosts.sort(
      (a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf(),
    );
    return sortedPosts.slice(0, limit);
  }

  /**
   * Retrieves all blog posts for a specific language, sorted by date.
   *
   * @param {string} lang - The language code.
   * @returns {Promise<CollectionEntry<'blog'>[]>} A promise that resolves to all sorted blog posts.
   */
  static async getPostsByLocale(lang: string): Promise<CollectionEntry<'blog'>[]> {
    const allPosts = await getCollection(
      'blog',
      (post) => post.id.startsWith(`${lang}/`) && !post.data.draft,
    );
    return allPosts.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
  }

  /**
   * Calculates previous and next post navigation for a given post.
   *
   * @param {CollectionEntry<'blog'>[]} allPosts - The sorted list of all posts.
   * @param {string} currentSlug - The slug of the current post.
   * @returns {{ previousPost: CollectionEntry<'blog'> | null, nextPost: CollectionEntry<'blog'> | null }} The previous and next posts.
   */
  static getPostNavigation(allPosts: CollectionEntry<'blog'>[], currentSlug: string) {
    const currentIndex = allPosts.findIndex((post) => post.id === currentSlug);
    const nextPost = currentIndex > 0 ? allPosts[currentIndex - 1] : null;
    const previousPost = currentIndex < allPosts.length - 1 ? allPosts[currentIndex + 1] : null;
    return { previousPost, nextPost };
  }

  /**
   * Finds related posts based on tags.
   *
   * @param {CollectionEntry<'blog'>[]} allPosts - The list of all posts to search within.
   * @param {string} currentSlug - The slug of the current post to exclude.
   * @param {string[]} tags - The tags of the current post.
   * @param {number} limit - The maximum number of related posts to return (default 3).
   * @returns {CollectionEntry<'blog'>[]} An array of related posts.
   */
  static getRelatedPosts(
    allPosts: CollectionEntry<'blog'>[],
    currentSlug: string,
    tags: string[] = [],
    limit: number = 3,
  ): CollectionEntry<'blog'>[] {
    if (!tags || tags.length === 0) return [];
    const relatedPosts = allPosts.filter(
      (post) => post.id !== currentSlug && tags.some((tag) => (post.data.tags || []).includes(tag)),
    );
    relatedPosts.sort((a, b) => {
      const aCommonTags = (a.data.tags || []).filter((tag) => tags.includes(tag)).length;
      const bCommonTags = (b.data.tags || []).filter((tag) => tags.includes(tag)).length;
      return bCommonTags !== aCommonTags
        ? bCommonTags - aCommonTags
        : b.data.pubDate.valueOf() - a.data.pubDate.valueOf();
    });
    return relatedPosts.slice(0, limit);
  }

  /**
   * Retrieves all unique tags for a specific language.
   *
   * @param {string} lang - The language code.
   * @returns {Promise<string[]>} A promise that resolves to an array of unique tags.
   */
  static async getUniqueTags(lang: string): Promise<string[]> {
    const allPosts = await BlogService.getPostsByLocale(lang);
    const tags = new Set<string>();
    allPosts.forEach((post) => 
      (post.data.tags || []).forEach((tag) => {
        // Normalize and trim to prevent duplicates due to spacing or unicode variants
        tags.add(tag.trim().normalize('NFC'));
      })
    );
    return Array.from(tags).sort();
  }

  /**
   * Retrieves all blog posts across all languages, sorted by date.
   * Useful for RSS feeds and search indexing.
   *
   * @returns {Promise<CollectionEntry<'blog'>[]>} A promise that resolves to all sorted blog posts.
   */
  static async getAllPosts(): Promise<CollectionEntry<'blog'>[]> {
    const allPosts = await getCollection('blog', (post) => !post.data.draft);
    return allPosts.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
  }

  /**
   * Retrieves all posts for a specific language filtered by a tag.
   *
   * @param {string} lang - The language code.
   * @param {string} tagSlugOrName - The tag to filter by (slugified or raw).
   * @returns {Promise<CollectionEntry<'blog'>[]>} A promise that resolves to an array of filtered blog posts.
   */
  static async getPostsByTag(
    lang: string,
    tagSlugOrName: string,
  ): Promise<CollectionEntry<'blog'>[]> {
    const allPosts = await BlogService.getPostsByLocale(lang);
    const { slugifyTag } = await import('@/i18n/utils');
    const { tagMappings } = await import('@/i18n/tag-mappings');
    
    const normalizedTag = tagSlugOrName.trim().normalize('NFC').toLowerCase();

    // Helper to find posts
    const findPosts = (tag: string) => allPosts.filter((post) =>
      (post.data.tags || []).some((t) => {
        const normalizedT = t.normalize('NFC');
        const sTag = slugifyTag(normalizedT).toLowerCase();
        return (
          sTag === tag || 
          normalizedT.toLowerCase() === tag
        );
      }),
    );

    let posts = findPosts(normalizedTag);

    // If no posts found and there is a mapping, try the mapped tag
    if (posts.length === 0 && tagMappings[normalizedTag] && tagMappings[normalizedTag][lang]) {
        const mappedTag = tagMappings[normalizedTag][lang].toLowerCase();
        posts = findPosts(mappedTag);
    }
    
    return posts;
  }

  /**
   * Retrieves popular tags and their counts for a specific language.
   *
   * @param {string} lang - The language code.
   * @param {number} limit - The maximum number of tags to return.
   * @returns {Promise<{ tag: string; count: number }[]>} A promise that resolves to an array of tags with counts.
   */
  static async getPopularTags(
    lang: string,
    limit: number = 10,
  ): Promise<{ tag: string; count: number }[]> {
    const allPosts = await BlogService.getPostsByLocale(lang);
    const tagCounts = new Map<string, number>();
    allPosts.forEach((post) =>
      (post.data.tags || []).forEach((tag) => tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)),
    );
    return Array.from(tagCounts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  }

  /**
   * Retrieves all unique authors for a specific language based on blog post data.
   *
   * @param {string} lang - The language code.
   * @returns {Promise<string[]>} A promise that resolves to an array of unique author names.
   */
  static async getUniqueAuthors(lang: string): Promise<string[]> {
    const allPosts = await BlogService.getPostsByLocale(lang);
    const authors = new Set<string>();
    allPosts.forEach((post) => {
      if (post.data.author) {
        authors.add(post.data.author.trim().normalize('NFC'));
      }
    });
    return Array.from(authors).sort();
  }

  /**
   * Retrieves all posts for a specific language filtered by an author.
   *
   * @param {string} lang - The language code.
   * @param {string} authorSlugOrName - The author to filter by (slugified or raw).
   * @returns {Promise<CollectionEntry<'blog'>[]>} A promise that resolves to an array of filtered blog posts.
   */
  static async getPostsByAuthor(
    lang: string,
    authorSlugOrName: string,
  ): Promise<CollectionEntry<'blog'>[]> {
    const allPosts = await BlogService.getPostsByLocale(lang);
    const { slugifyTag } = await import('@/i18n/utils');
    const normalizedAuthor = authorSlugOrName.trim().normalize('NFC').toLowerCase();
    
    return allPosts.filter((post) => {
      if (!post.data.author) return false;
      const normalizedA = post.data.author.normalize('NFC');
      const sAuthor = slugifyTag(normalizedA).toLowerCase();
      return (
        sAuthor === normalizedAuthor || 
        normalizedA.toLowerCase() === normalizedAuthor
      );
    });
  }

  /**
   * Retrieves details for a specific author from the 'authors' collection.
   *
   * @param {string} authorName - The raw name of the author.
   * @returns {Promise<CollectionEntry<'authors'> | null>} The author entry or null if not found.
   */
  static async getAuthorDetails(authorName: string): Promise<CollectionEntry<'authors'> | null> {
    const authors = await getCollection('authors');
    const { slugifyTag } = await import('@/i18n/utils');
    const normalizedSlug = slugifyTag(authorName).toLowerCase();
    
    return authors.find(a => 
      slugifyTag(a.data.name).toLowerCase() === normalizedSlug || 
      a.id.toLowerCase() === normalizedSlug ||
      a.data.name.trim().toLowerCase() === authorName.trim().toLowerCase()
    ) || null;

  }

  /**
   * Generates static paths for tag pages.
   *
   * @returns {Promise<Array<{ params: { lang: string; tag: string }, props: { tag: string } }>>}
   */
  static async getStaticTagPaths(): Promise<
    Array<{ params: { lang: string; tag: string }; props: { tag: string } }>
  > {
    const { slugifyTag } = await import('@/i18n/utils');
    const languages = Object.keys(LOCALES);
    const paths = [];
    for (const lang of languages) {
      const uniqueTags = await BlogService.getUniqueTags(lang);
      for (const tag of uniqueTags) {
        const tagSlug = slugifyTag(tag);
        if (tagSlug) {
          paths.push({ params: { lang, tag: tagSlug }, props: { tag: tag } });
        }
      }
    }
    return paths;
  }

  /**
   * Generates static paths for all blog posts.
   * Used in [lang]/blog/[...slug].astro.
   *
   * @returns {Promise<Array<{ params: { lang: string; slug: string }, props: CollectionEntry<'blog'> }>>}
   */
  static async getStaticPaths(): Promise<
    Array<{ params: { lang: string; slug: string }; props: CollectionEntry<'blog'> }>
  > {
    const posts = await BlogService.getAllPosts();
    return posts.map((post) => {
      const [lang, ...slugParts] = post.id.replace(/\.mdx?$/, '').split('/');
      const slug = slugParts.join('/');
      return { params: { lang, slug }, props: post };
    });
  }
}
