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

/** EmDash 1.8.0 code PT node (verified parser/serializer + content Code.astro renderer): _type:'code', language?, code. */
export interface PortableTextCodeBlock {
  _type: 'code';
  _key: string;
  language?: string;
  code: string;
}

export interface IntermediateCodeBlock {
  _type: 'intermediate.codeBlock';
  _key: string;
  language?: string;
  code: string;
  source: string;
  originalConstruct: 'code';
  verifiedEmDashSchema: false;
}

export interface IntermediateImageReference {
  _type: 'intermediate.imageReference';
  _key: string;
  sourcePathOrUrl: string;
  alt?: string;
  originalConstruct: 'image';
  verifiedEmDashSchema: false;
}

export interface IntermediateRawBody {
  _type: 'intermediate.rawBody';
  _key: string;
  source: string;
  originalConstruct: 'raw-body';
  verifiedEmDashSchema: false;
  reason: string;
}

export type VerifiedPortableTextNode = PortableTextBlock | PortableTextCodeBlock;
export type IntermediateMigrationNode =
  IntermediateCodeBlock | IntermediateImageReference | IntermediateRawBody;
export type MigrationBodyNode = VerifiedPortableTextNode | IntermediateMigrationNode;

export interface NormalizedPost {
  sourceId: string;
  sourcePath: string;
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
  verifiedPortableText: VerifiedPortableTextNode[];
  intermediateNodes: IntermediateMigrationNode[];
  unknownFrontmatter: Record<string, unknown>;
}

export interface NormalizedAuthor {
  sourceId: string;
  sourcePath: string;
  contentType: 'author';
  locale?: string;
  slug: string;
  name: string;
  bio: string;
  bioPortableText: VerifiedPortableTextNode[];
  bioIntermediateNodes: IntermediateMigrationNode[];
  bodyMarkdown?: string;
  bodyPortableText: VerifiedPortableTextNode[];
  bodyIntermediateNodes: IntermediateMigrationNode[];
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
  /** local path vs external URL (by source value). */
  kind: 'local' | 'external';
  /** true only for local references whose target file was not found. */
  missingLocal: boolean;
  localAvailable: boolean;
  /** file extension when detectable. */
  mediaType?: string;
  requiresManualReview: boolean;
  /** Preserved source attribution/caption metadata. Never inferred. */
  caption?: string;
  creditText?: string;
  copyrightNotice?: string;
  creator?: string;
  license?: string;
  acquireLicensePage?: string;
  /** Declared media type when the source states one (none in the current schema). */
  declaredType?: string;
}

export interface TranslationLocaleEntry {
  sourcePath: string;
  sourceId: string;
  slug: string;
  title?: string;
}
export interface TranslationCollision {
  locale: string;
  kept: TranslationLocaleEntry;
  dropped: TranslationLocaleEntry;
  reason: string;
}
export interface TranslationCandidate {
  key: string;
  locales: Record<string, TranslationLocaleEntry>;
  collisions: TranslationCollision[];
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
