import fs from 'node:fs/promises';
import path from 'node:path';
import { parseFrontmatter } from './frontmatter.js';
import type { Diagnostic, SourceDocument } from './types.js';
import { posixPath, sha256, walkFiles } from './utils.js';

export interface DiscoverOptions {
  rootDir: string;
  blogDir?: string;
  authorsDir?: string;
}

export async function discoverSources(
  opts: DiscoverOptions,
): Promise<{ documents: SourceDocument[]; diagnostics: Diagnostic[] }> {
  const blogDir = opts.blogDir ?? path.join(opts.rootDir, 'src/content/blog');
  const authorsDir = opts.authorsDir ?? path.join(opts.rootDir, 'src/content/authors');
  const diagnostics: Diagnostic[] = [];
  const documents: SourceDocument[] = [];

  const blogFiles = (await safeWalk(blogDir)).filter(isContentFile);
  const authorFiles = (await safeWalk(authorsDir)).filter(isContentFile);

  for (const file of blogFiles) {
    const raw = await fs.readFile(file, 'utf8');
    const relativePath = posixPath(path.relative(opts.rootDir, file));
    const fm = parseFrontmatter(raw, relativePath);
    diagnostics.push(...fm.diagnostics);
    const locale = inferLocale(file, blogDir, fm.data);
    const slug = pickSlug(fm.data, file);
    documents.push({
      kind: 'blog',
      sourcePath: file,
      relativePath,
      sourceHash: sha256(raw),
      locale,
      slug,
      extension: file.endsWith('.mdx') ? '.mdx' : '.md',
      raw,
      frontmatter: fm.data,
      body: fm.body,
    });
  }

  for (const file of authorFiles) {
    const raw = await fs.readFile(file, 'utf8');
    const relativePath = posixPath(path.relative(opts.rootDir, file));
    const fm = parseFrontmatter(raw, relativePath);
    diagnostics.push(...fm.diagnostics);
    const slug = pickAuthorSlug(fm.data, file);
    documents.push({
      kind: 'author',
      sourcePath: file,
      relativePath,
      sourceHash: sha256(raw),
      slug,
      extension: file.endsWith('.mdx') ? '.mdx' : '.md',
      raw,
      frontmatter: fm.data,
      body: fm.body,
    });
  }

  documents.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return { documents, diagnostics };
}

async function safeWalk(dir: string): Promise<string[]> {
  try {
    return await walkFiles(dir);
  } catch (e: any) {
    if (e?.code === 'ENOENT') return [];
    throw e;
  }
}

function isContentFile(file: string): boolean {
  return (file.endsWith('.md') || file.endsWith('.mdx')) && !path.basename(file).startsWith('_');
}

function inferLocale(
  file: string,
  blogDir: string,
  data: Record<string, unknown>,
): string | undefined {
  const rel = posixPath(path.relative(blogDir, file));
  const seg = rel.split('/')[0];
  if (seg === 'en' || seg === 'es' || seg === 'ja') return seg;
  if (typeof data.lang === 'string' && data.lang.trim()) return data.lang.trim();
  return undefined;
}

function pickSlug(data: Record<string, unknown>, file: string): string | undefined {
  if (typeof data.slug === 'string' && data.slug.trim()) return data.slug.trim();
  const base = path.basename(file).replace(/\.(md|mdx)$/, '');
  return base;
}

function pickAuthorSlug(data: Record<string, unknown>, file: string): string {
  if (typeof data.slug === 'string' && data.slug.trim()) return data.slug.trim();
  return path
    .basename(file)
    .replace(/\.(md|mdx)$/, '')
    .toLowerCase();
}
