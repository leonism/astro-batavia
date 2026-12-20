import type { Diagnostic, NormalizedAuthor, NormalizedPost, SourceDocument } from './types.js';
import { convertBodyToPortableText } from './portable-text.js';
import { sha256, stableStringify } from './utils.js';

export interface NormalizedResult {
  document?: NormalizedPost | NormalizedAuthor;
  diagnostics: Diagnostic[];
  blocked: boolean;
}

const KNOWN_POST_FIELDS = new Set([
  'title',
  'slug',
  'lang',
  'categories',
  'description',
  'keywords',
  'author',
  'authorImage',
  'authorURL',
  'pubDate',
  'editDate',
  'heroImage',
  'heroImageAlt',
  'tags',
  'draft',
  'comment',
  'robots',
  'canonicalURL',
  'readingTime',
  'faqs',
  'review',
  'license',
  'acquireLicensePage',
  'creditText',
  'copyrightNotice',
  'creator',
]);
const KNOWN_AUTHOR_FIELDS = new Set(['name', 'bio', 'avatar', 'role', 'social', 'sameAs', 'slug']);

export function normalizeDocument(doc: SourceDocument): NormalizedResult {
  if (doc.kind === 'author') return normalizeAuthor(doc);
  return normalizePost(doc);
}

function normalizePost(doc: SourceDocument): NormalizedResult {
  const diagnostics: Diagnostic[] = [];
  const fm = doc.frontmatter;
  const locale = doc.locale ?? (typeof fm.lang === 'string' ? fm.lang : undefined);
  const slug = typeof fm.slug === 'string' ? fm.slug.trim() : doc.slug;

  if (!locale) diagnostics.push(err(doc, 'locale', 'Missing locale (path segment or lang)'));
  if (!slug) diagnostics.push(err(doc, 'slug', 'Missing slug'));
  if (!isNonEmptyString(fm.title)) diagnostics.push(err(doc, 'title', 'Missing required title'));
  if (!isNonEmptyString(fm.description))
    diagnostics.push(err(doc, 'description', 'Missing required description'));
  if (fm.pubDate == null || String(fm.pubDate).trim() === '')
    diagnostics.push(err(doc, 'pubDate', 'Missing required pubDate'));
  if (!Array.isArray(fm.categories))
    diagnostics.push(err(doc, 'categories', 'Missing required categories array'));
  if (!Array.isArray(fm.tags)) diagnostics.push(err(doc, 'tags', 'Missing required tags array'));
  if (typeof fm.draft !== 'boolean')
    diagnostics.push(err(doc, 'draft', 'Missing required draft boolean'));

  // dates normalization
  const pubDate = toIso(fm.pubDate);
  const editDate = toIso(fm.editDate);
  if (fm.pubDate != null && !pubDate) diagnostics.push(err(doc, 'pubDate', 'Invalid pubDate'));
  if (fm.editDate != null && !editDate) diagnostics.push(err(doc, 'editDate', 'Invalid editDate'));

  const unknownFrontmatter: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fm)) {
    if (!KNOWN_POST_FIELDS.has(k)) unknownFrontmatter[k] = v;
  }
  if (Object.keys(unknownFrontmatter).length > 0) {
    diagnostics.push({
      sourcePath: doc.relativePath,
      locale,
      slug,
      construct: 'frontmatter-unknown-fields',
      severity: 'warning',
      reason: `Unknown/unmapped frontmatter fields preserved: ${Object.keys(unknownFrontmatter).sort().join(', ')}`,
      remediation: 'Review mapping before remote import.',
    });
  }

  const converted = convertBodyToPortableText(doc.body, {
    sourcePath: doc.relativePath,
    locale,
    slug,
    extension: doc.extension,
  });
  diagnostics.push(...converted.diagnostics);

  const normalized: NormalizedPost = {
    sourceId: `post:${locale ?? 'unknown'}:${slug ?? doc.relativePath}`,
    sourcePath: doc.relativePath,
    contentType: 'post',
    locale: locale ?? 'unknown',
    slug: slug ?? doc.relativePath,
    title: asString(fm.title),
    description: asOptionalString(fm.description),
    pubDate,
    editDate,
    draft: typeof fm.draft === 'boolean' ? fm.draft : true,
    authorRef: asOptionalString(fm.author),
    authorImage: asOptionalString(fm.authorImage),
    authorURL: asOptionalString(fm.authorURL),
    comment: typeof fm.comment === 'boolean' ? fm.comment : undefined,
    readingTime: asOptionalString(fm.readingTime),
    categories: stringArray(fm.categories),
    tags: stringArray(fm.tags),
    keywords: stringArray(fm.keywords),
    heroImage: asOptionalString(fm.heroImage),
    heroImageAlt: asOptionalString(fm.heroImageAlt),
    seo: { canonicalURL: asOptionalString(fm.canonicalURL), robots: asOptionalString(fm.robots) },
    faqs: parseFaqs(fm.faqs),
    review: isObject(fm.review) ? (fm.review as Record<string, unknown>) : undefined,
    license: asOptionalString(fm.license),
    acquireLicensePage: asOptionalString(fm.acquireLicensePage),
    creditText: asOptionalString(fm.creditText),
    copyrightNotice: asOptionalString(fm.copyrightNotice),
    creator: asOptionalString(fm.creator),
    verifiedPortableText: converted.verifiedPortableText,
    intermediateNodes: converted.intermediateNodes,
    unknownFrontmatter,
  };

  const blocked = diagnostics.some((d) => d.severity === 'error') || converted.blocked;
  return { document: normalized, diagnostics, blocked };
}

function normalizeAuthor(doc: SourceDocument): NormalizedResult {
  const diagnostics: Diagnostic[] = [];
  const fm = doc.frontmatter;
  const slug =
    typeof fm.slug === 'string' && fm.slug.trim() ? fm.slug.trim() : (doc.slug ?? doc.relativePath);

  if (!isNonEmptyString(fm.name))
    diagnostics.push(err(doc, 'name', 'Missing required author name'));
  if (!isNonEmptyString(fm.bio)) diagnostics.push(err(doc, 'bio', 'Missing required author bio'));

  const unknownFrontmatter: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fm)) {
    if (!KNOWN_AUTHOR_FIELDS.has(k)) unknownFrontmatter[k] = v;
  }
  if (Object.keys(unknownFrontmatter).length > 0) {
    diagnostics.push({
      sourcePath: doc.relativePath,
      slug,
      construct: 'frontmatter-unknown-fields',
      severity: 'warning',
      reason: `Unknown/unmapped frontmatter fields preserved: ${Object.keys(unknownFrontmatter).sort().join(', ')}`,
      remediation: 'Review mapping before remote import.',
    });
  }

  const bioText = asString(fm.bio);
  // bio as markdown-ish plain text -> portable text paragraphs
  const bioConverted = convertBodyToPortableText(bioText, {
    sourcePath: doc.relativePath,
    slug,
    extension: '.md',
  });
  diagnostics.push(
    ...bioConverted.diagnostics.map((d) => ({ ...d, construct: `bio:${d.construct}` })),
  );

  const bodyMarkdown = doc.body.trim() ? doc.body : undefined;
  const bodyConverted = bodyMarkdown
    ? convertBodyToPortableText(bodyMarkdown, {
        sourcePath: doc.relativePath,
        slug,
        extension: doc.extension,
      })
    : { verifiedPortableText: [], intermediateNodes: [], diagnostics: [] as any[], blocked: false };
  if (bodyMarkdown) {
    diagnostics.push(
      ...bodyConverted.diagnostics.map((d) => ({ ...d, construct: `body:${d.construct}` })),
    );
    diagnostics.push({
      sourcePath: doc.relativePath,
      slug,
      construct: 'author-body',
      severity: 'warning',
      reason:
        'Author document has body content outside frontmatter; preserved in bodyPortableText/bodyMarkdown.',
      remediation: 'Confirm target EmDash author body mapping before import.',
    });
  }

  const normalized: NormalizedAuthor = {
    sourceId: `author:${slug}`,
    sourcePath: doc.relativePath,
    contentType: 'author',
    slug,
    name: asString(fm.name),
    bio: bioText,
    bioPortableText: bioConverted.verifiedPortableText,
    bioIntermediateNodes: bioConverted.intermediateNodes,
    bodyMarkdown,
    bodyPortableText: bodyConverted.verifiedPortableText,
    bodyIntermediateNodes: bodyConverted.intermediateNodes,
    avatar: asOptionalString(fm.avatar),
    role: asOptionalString(fm.role),
    social: isObject(fm.social)
      ? Object.fromEntries(
          Object.entries(fm.social as Record<string, unknown>)
            .filter(([, v]) => typeof v === 'string')
            .map(([k, v]) => [k, String(v)]),
        )
      : {},
    sameAs: stringArray(fm.sameAs),
    unknownFrontmatter,
  };
  const blocked =
    diagnostics.some((d) => d.severity === 'error') || (bodyConverted as any).blocked === true;

  return { document: normalized, diagnostics, blocked };
}

function err(doc: SourceDocument, construct: string, reason: string): Diagnostic {
  return {
    sourcePath: doc.relativePath,
    locale: doc.locale,
    slug: doc.slug,
    construct,
    severity: 'error',
    reason,
  };
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}
function asString(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : String(v);
}
function asOptionalString(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v : undefined;
}
function stringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
}
function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function toIso(v: unknown): string | undefined {
  if (v == null || v === '') return undefined;
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString();
}
function parseFaqs(v: unknown): Array<{ question: string; answer: string }> {
  if (!Array.isArray(v)) return [];
  return v.flatMap((item) => {
    if (!isObject(item)) return [];
    const q = asOptionalString(item.question);
    const a = asOptionalString(item.answer);
    if (!q || !a) return [];
    return [{ question: q, answer: a }];
  });
}

export function payloadHash(doc: NormalizedPost | NormalizedAuthor): string {
  return sha256(stableStringify(doc));
}
