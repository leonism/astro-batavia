export type ContentKind = 'blog' | 'author';

export type DiagnosticSeverity = 'info' | 'warning' | 'error';

export interface Diagnostic {
  sourcePath: string;
  locale?: string;
  slug?: string;
  construct: string;
  location?: string;
  severity: DiagnosticSeverity;
  reason: string;
  remediation?: string;
}

export interface SourceDocument {
  kind: ContentKind;
  sourcePath: string;
  relativePath: string;
  sourceHash: string;
  locale?: string;
  slug?: string;
  extension: '.md' | '.mdx';
  raw: string;
  frontmatter: Record<string, unknown>;
  body: string;
}

export interface PortableTextSpan {
  _type: 'span';
  _key: string;
  text: string;
  marks?: string[];
}

export interface PortableTextMarkDef {
  _key: string;
  _type: string;
  [key: string]: unknown;
}

export interface PortableTextBlock {
  _type: 'block';
  _key: string;
  style: string;
  children: PortableTextSpan[];
  markDefs: PortableTextMarkDef[];
  listItem?: 'bullet' | 'number';
  level?: number;
}

export interface PortableTextCodeBlock {
  _type: 'codeBlock';
  _key: string;
  language?: string;
  code: string;
  source: string;
}

export interface PortableTextImage {
  _type: 'imageReference';
  _key: string;
  sourcePathOrUrl: string;
  alt?: string;
}

export type PortableTextNode = PortableTextBlock | PortableTextCodeBlock | PortableTextImage;

export interface NormalizedPost {
  sourceId: string;
  contentType: 'post';
  locale: string;
  slug: string;
  title: string;
  description?: string;
  pubDate?: string;
  editDate?: string;
  draft: boolean;
  authorRef?: string;
  authorImage?: string;
  authorURL?: string;
  comment?: boolean;
  readingTime?: string;
  categories: string[];
  tags: string[];
  keywords: string[];
  heroImage?: string;
  heroImageAlt?: string;
  seo: {
    canonicalURL?: string;
    robots?: string;
  };
  faqs: Array<{ question: string; answer: string }>;
  review?: Record<string, unknown>;
  license?: string;
  acquireLicensePage?: string;
  creditText?: string;
  copyrightNotice?: string;
  creator?: string;
  body: PortableTextNode[];
  unknownFrontmatter: Record<string, unknown>;
}

export interface NormalizedAuthor {
  sourceId: string;
  contentType: 'author';
  locale?: string;
  slug: string;
  name: string;
  bio: string;
  bioPortableText: PortableTextNode[];
  bodyMarkdown?: string;
  bodyPortableText: PortableTextNode[];
  avatar?: string;
  role?: string;
  social: Record<string, string>;
  sameAs: string[];
  unknownFrontmatter: Record<string, unknown>;
}

export type NormalizedDocument = NormalizedPost | NormalizedAuthor;

export interface ManifestEntry {
  sourceId: string;
  contentType: 'post' | 'author';
  locale?: string;
  slug: string;
  sourcePath: string;
  sourceHash: string;
  normalizedPayloadHash: string;
  validationStatus: 'valid' | 'invalid';
  conversionStatus: 'converted' | 'blocked';
  diagnostics: Diagnostic[];
  migrationStatus: 'pending';
}

export interface MigrationManifest {
  version: 1;
  generatedAt: 'deterministic';
  entries: ManifestEntry[];
}

export interface MediaReference {
  sourcePath: string;
  locale?: string;
  slug?: string;
  field: string;
  value: string;
  altText?: string;
  localAvailable: boolean;
  mediaType?: string;
  requiresManualReview: boolean;
}

export interface TranslationCandidate {
  key: string;
  locales: Record<string, { sourcePath: string; slug: string; title?: string }>;
  missingLocales: string[];
  inconsistent: string[];
  verified: false;
}

export interface MigrationReport {
  totals: {
    discovered: number;
    byLocale: Record<string, number>;
    byFormat: Record<string, number>;
    valid: number;
    invalid: number;
    converted: number;
    blocked: number;
    validationErrors: number;
    conversionErrors: number;
    unsupportedConstructs: number;
    missingAuthorReferences: number;
    duplicateIdentifiers: number;
    translationCandidates: number;
    missingTranslationVariants: number;
    mediaReferences: number;
    warnings: number;
    errors: number;
  };
  diagnostics: Diagnostic[];
  media: MediaReference[];
  translationCandidates: TranslationCandidate[];
  documents: Array<{
    sourcePath: string;
    contentType: 'post' | 'author';
    locale?: string;
    slug: string;
    validationStatus: 'valid' | 'invalid';
    conversionStatus: 'converted' | 'blocked';
    diagnosticsCount: number;
  }>;
}
