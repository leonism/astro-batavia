import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Diagnostic, MediaReference } from './types.js';
import { posixPath, sha256, stableStringify } from './utils.js';

/**
 * Stage 3D-3 offline media inventory.
 *
 * Evidence rules:
 * - External http(s) URLs are validated structurally and never fetched.
 * - Local assets are resolved inside the repository only; traversal/symlink escapes are blocked.
 * - SHA-256 is computed from local file bytes only.
 * - Proposed R2 keys are content-addressed and are NOT EmDash media IDs.
 */

export type MediaClassification =
  | 'external-http-url'
  | 'local-repo-asset'
  | 'relative-asset-path'
  | 'absolute-local-path'
  | 'data-uri'
  | 'unsupported-scheme'
  | 'missing-reference'
  | 'invalid-reference'
  | 'ambiguous-reference';

export type MediaFindingSeverity = 'info' | 'warning' | 'error';

export interface MediaFinding {
  code: string;
  severity: MediaFindingSeverity;
  message: string;
}

export interface MediaInventoryEntry {
  referenceId: string;
  sourcePath: string;
  locale?: string;
  slug?: string;
  field: string;
  /** Original source value, verbatim. Machine evidence only. */
  value: string;
  /** Human-safe value (URL query/fragment values redacted). */
  displayValue: string;
  altText?: string;
  caption?: string;
  creditText?: string;
  copyrightNotice?: string;
  creator?: string;
  license?: string;
  acquireLicensePage?: string;
  declaredType?: string;
  classification: MediaClassification;
  scheme?: string;
  hostname?: string;
  urlPath?: string;
  queryPresent: boolean;
  fragmentPresent: boolean;
  extension?: string;
  /** Repository-relative POSIX path for local candidates. */
  localPath?: string;
  localExists: boolean;
  localInsideRepo: boolean;
  symlink: boolean;
  symlinkTarget?: string;
  symlinkTargetInsideRepo?: boolean;
  sizeBytes?: number;
  sha256?: string;
  /** Conservative equivalence key; null when equivalence cannot be proven. */
  normalizationKey: string | null;
  findings: MediaFinding[];
  duplicateGroupIds: string[];
  uploadReady: boolean;
  requiresControlledRetrieval: boolean;
  proposedR2Key?: string;
  /** Never fabricated in this offline stage. */
  emdashMediaId: null;
}

export type MediaDuplicateKind =
  | 'exact-duplicate-reference'
  | 'repeated-url'
  | 'normalized-url-equivalent'
  | 'identical-local-file'
  | 'unproven-similarity';

export interface MediaDuplicateGroup {
  groupId: string;
  kind: MediaDuplicateKind;
  /** Human-safe group key. */
  key: string;
  referenceIds: string[];
  sourcePaths: string[];
  values: string[];
  evidence: string;
  /** True only when the group is safe to collapse into one upload candidate. */
  mergeable: boolean;
}

export interface MediaInventory {
  version: 1;
  generatedAt: 'deterministic';
  stage: '3d3-media-inventory';
  emdashVersion: '1.8.0';
  normalizationRules: string[];
  entries: MediaInventoryEntry[];
  totals: MediaInventoryTotals;
}

export interface MediaInventoryTotals {
  totalReferences: number;
  byClassification: Record<string, number>;
  byField: Record<string, number>;
  uniqueExternalUrls: number;
  uniqueNormalizedExternalUrls: number;
  uniqueLocalAssets: number;
  duplicateReferenceGroups: number;
  identicalLocalAssetGroups: number;
  missingLocalAssets: number;
  invalidReferences: number;
  unsupportedReferences: number;
  dataUriReferences: number;
  ambiguousReferences: number;
  missingAltText: number;
  missingAttribution: number;
  uploadReady: number;
  requiresControlledRetrieval: number;
  proposedR2Keys: number;
  emdashMediaIdsAssigned: number;
  externalUrlsFetched: number;
}

export interface MediaInventoryReport {
  version: 1;
  generatedAt: 'deterministic';
  stage: '3d3-media-inventory';
  emdashVersion: '1.8.0';
  normalizationRules: string[];
  totals: MediaInventoryTotals;
  classifications: Array<{ classification: MediaClassification; count: number }>;
  duplicateGroups: MediaDuplicateGroup[];
  missingMetadata: {
    missingAltText: Array<{
      referenceId: string;
      sourcePath: string;
      field: string;
      value: string;
    }>;
    missingAttribution: Array<{
      referenceId: string;
      sourcePath: string;
      field: string;
      declared: string[];
      missing: string[];
    }>;
  };
  unresolvedReferences: Array<{
    referenceId: string;
    sourcePath: string;
    field: string;
    displayValue: string;
    classification: MediaClassification;
    reasons: string[];
  }>;
  diagnostics: Diagnostic[];
  emdashCompatibility: {
    version: '1.8.0';
    r2KeyIsNotMediaId: true;
    mediaIdsAssigned: 0;
    fieldTargets: Record<string, string>;
    note: string;
  };
  uploadManifestTotals: MediaUploadManifest['totals'];
  /** Filled by import-plan integration; separate before/after diagnostics. */
  importPlanImpact: MediaImportPlanImpact | null;
}

export interface MediaImportPlanImpact {
  mediaReferences: number;
  mediaDiagnosticsBefore: number;
  mediaDiagnosticsAfter: number;
  mediaDiagnosticsResolved: number;
  totalUnresolvedDiagnosticsBefore: number;
  totalUnresolvedDiagnosticsAfter: number;
  eligibleReadyBefore: number;
  eligibleReadyAfter: number;
  uploadReady: number;
  requiresControlledRetrieval: number;
  importReadyAfter: number;
}

export interface MediaUploadManifestEntry {
  referenceId: string;
  sourcePath: string;
  locale?: string;
  slug?: string;
  field: string;
  displayValue: string;
  classification: MediaClassification;
  status: 'ready' | 'requires-controlled-retrieval' | 'blocked';
  uploadReady: boolean;
  requiresControlledRetrieval: boolean;
  proposedR2Key: string | null;
  sha256: string | null;
  sizeBytes: number | null;
  extension: string | null;
  blockers: string[];
  emdashMediaId: null;
}

export interface MediaUploadManifest {
  version: 1;
  generatedAt: 'deterministic';
  stage: '3d3-media-inventory';
  emdashVersion: '1.8.0';
  storage: {
    provider: 'r2';
    bucket: null;
    prefix: string;
    keyStrategy: string;
    note: string;
  };
  entries: MediaUploadManifestEntry[];
  totals: {
    references: number;
    ready: number;
    requiresControlledRetrieval: number;
    blocked: number;
    uniqueProposedKeys: number;
    emdashMediaIdsAssigned: number;
  };
}

export interface MediaInventoryResult {
  inventory: MediaInventory;
  report: MediaInventoryReport;
  uploadManifest: MediaUploadManifest;
  duplicateGroups: MediaDuplicateGroup[];
}

const R2_PREFIX = 'media/';
const SAFE_EXTENSION = /^[a-z0-9]{1,8}$/;

export const MEDIA_NORMALIZATION_RULES = [
  'External URLs: lowercase scheme and hostname, drop default port (80/443), drop fragment, preserve query string verbatim (order and values unchanged).',
  'External URLs with different query strings are never treated as equivalent.',
  'Local assets: equivalence is repository-relative POSIX path equality after safe resolution inside the repository.',
  'Identical local files are grouped by SHA-256 plus size, not by filename.',
  'Similar filename/display name without equal URL, path, or SHA-256 is reported as unproven similarity and never merged.',
  'All source references are preserved; duplicate groups never delete or rewrite a reference.',
];

export const MEDIA_SCHEMA_EVIDENCE = [
  'emdash@1.8.0 contentCreateBody.data.featured_image is an image field resolved to a media reference; contentCreateBody.seo.image is a URL or /_emdash/api/media/file/<storageKey>, not a media ID.',
  'emdash@1.8.0 bylineCreateBody.avatarMediaId is a media ID string.',
  'emdash@1.8.0 inline Portable Text image node schema is not verified in the inspected build; inline image references stay intermediate/blocking.',
  'R2 object keys and EmDash media IDs are separate identifiers; this stage assigns neither.',
];

function realRoot(rootDir: string): string {
  try {
    return fs.realpathSync(path.resolve(rootDir));
  } catch {
    return path.resolve(rootDir);
  }
}

/** Containment check on physical paths; resolves macOS /var -> /private/var aliases. */
function isInsideRepo(rootDir: string, candidate: string): boolean {
  const root = realRoot(rootDir);
  const abs = path.resolve(candidate);
  let physical = abs;
  try {
    // Resolve directory aliases (macOS /var -> /private/var) but keep the final
    // component unresolved so a symlink is detected by lstat, not skipped here.
    physical = path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs));
  } catch {
    // Missing paths keep their lexical form; traversal is still detected.
  }
  const rel = path.relative(root, physical);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function repoRelative(rootDir: string, candidate: string): string {
  return posixPath(path.relative(path.resolve(rootDir), path.resolve(candidate)));
}

function repoRelativeReal(rootDir: string, candidate: string): string {
  return posixPath(path.relative(realRoot(rootDir), candidate));
}

function safeExtension(value: string): string | undefined {
  const pathPart = value.split('?')[0]?.split('#')[0] ?? value;
  const base = pathPart.split('/').pop() ?? '';
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return undefined;
  const ext = base.slice(idx + 1).toLowerCase();
  return SAFE_EXTENSION.test(ext) ? ext : undefined;
}

function redactValue(value: string): string {
  if (/^data:/i.test(value)) {
    const comma = value.indexOf(',');
    return comma === -1 ? 'data:<redacted>' : `${value.slice(0, comma)},<redacted>`;
  }
  if (/^https?:\/\//i.test(value)) {
    try {
      const u = new URL(value);
      const query = u.search ? '?<redacted>' : '';
      const fragment = u.hash ? '#<redacted>' : '';
      return `${u.protocol}//${u.hostname}${u.port ? `:${u.port}` : ''}${u.pathname}${query}${fragment}`;
    } catch {
      return '<invalid-url>';
    }
  }
  return value;
}

function normalizeExternalUrl(u: URL): string {
  const scheme = u.protocol.toLowerCase();
  const host = u.hostname.toLowerCase();
  const defaultPort =
    (scheme === 'http:' && u.port === '80') || (scheme === 'https:' && u.port === '443');
  const port = u.port && !defaultPort ? `:${u.port}` : '';
  const pathname = u.pathname || '/';
  // Fragment dropped: it does not identify a different HTTP resource.
  // Query preserved verbatim: parameter order/value may change the resource.
  return `${scheme}//${host}${port}${pathname}${u.search}`;
}

interface ClassifiedLocal {
  classification: MediaClassification;
  localPath?: string;
  localExists: boolean;
  localInsideRepo: boolean;
  symlink: boolean;
  symlinkTarget?: string;
  symlinkTargetInsideRepo?: boolean;
  sizeBytes?: number;
  sha256?: string;
  findings: MediaFinding[];
}

function classifyLocalReference(ref: MediaReference, rootDir: string): ClassifiedLocal {
  const value = ref.value.trim();
  const findings: MediaFinding[] = [];
  const base: ClassifiedLocal = {
    classification: 'relative-asset-path',
    localExists: false,
    localInsideRepo: false,
    symlink: false,
    findings,
  };

  const looksAbsolute = value.startsWith('/');
  const looksWindowsAbsolute = /^[a-zA-Z]:[\\/]/.test(value);
  base.classification =
    looksAbsolute || looksWindowsAbsolute ? 'absolute-local-path' : 'relative-asset-path';

  const candidates: string[] = [];
  if (looksWindowsAbsolute) {
    candidates.push(path.resolve(value));
  } else if (looksAbsolute) {
    // Site-absolute references commonly map to the repository's public/ directory.
    candidates.push(path.resolve(rootDir, `.${value}`));
    candidates.push(path.resolve(rootDir, 'public', `.${value}`));
  } else {
    candidates.push(path.resolve(rootDir, path.dirname(ref.sourcePath), value));
    candidates.push(path.resolve(rootDir, value));
    candidates.push(path.resolve(rootDir, 'public', value));
  }

  const resolved = candidates.find((c) => fs.existsSync(c));
  if (!resolved) {
    findings.push({
      code: 'local-asset-missing',
      severity: 'warning',
      message: 'Referenced local asset does not exist at any safe candidate path.',
    });
    return base;
  }

  const inside = isInsideRepo(rootDir, resolved);
  base.localExists = true;
  base.localInsideRepo = inside;
  base.localPath = repoRelative(rootDir, resolved);

  if (!inside) {
    findings.push({
      code: 'path-traversal-blocked',
      severity: 'error',
      message: 'Resolved asset path is outside the repository; reference is blocked.',
    });
    return base;
  }

  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(resolved);
  } catch {
    findings.push({
      code: 'local-asset-unreadable',
      severity: 'error',
      message: 'Asset metadata could not be read.',
    });
    return base;
  }

  let contentPath = resolved;
  if (stat.isSymbolicLink()) {
    base.symlink = true;
    try {
      const real = fs.realpathSync(resolved);
      base.symlinkTarget = repoRelativeReal(rootDir, real);
      base.symlinkTargetInsideRepo = isInsideRepo(rootDir, real);
      if (!base.symlinkTargetInsideRepo) {
        findings.push({
          code: 'symlink-escapes-repo',
          severity: 'error',
          message: `Symlink target "${base.symlinkTarget}" is outside the repository; reference is blocked.`,
        });
        return base;
      }
      findings.push({
        code: 'symlink-inside-repo',
        severity: 'info',
        message: `Symlink target "${base.symlinkTarget}" stays inside the repository.`,
      });
      contentPath = real;
    } catch {
      findings.push({
        code: 'symlink-broken',
        severity: 'error',
        message: 'Symlink target could not be resolved.',
      });
      return base;
    }
  }

  try {
    const targetStat = fs.statSync(contentPath);
    if (!targetStat.isFile()) {
      findings.push({
        code: 'local-asset-not-regular-file',
        severity: 'warning',
        message: 'Resolved asset is not a regular file.',
      });
      return base;
    }
    base.sizeBytes = targetStat.size;
    base.sha256 = createHash('sha256').update(fs.readFileSync(contentPath)).digest('hex');
    base.classification = 'local-repo-asset';
  } catch {
    findings.push({
      code: 'local-asset-unreadable',
      severity: 'error',
      message: 'Asset content could not be hashed.',
    });
  }

  return base;
}

function baseEntry(
  ref: MediaReference,
): Omit<
  MediaInventoryEntry,
  | 'classification'
  | 'queryPresent'
  | 'fragmentPresent'
  | 'localExists'
  | 'localInsideRepo'
  | 'symlink'
  | 'normalizationKey'
  | 'findings'
  | 'duplicateGroupIds'
  | 'uploadReady'
  | 'requiresControlledRetrieval'
  | 'emdashMediaId'
> {
  return {
    referenceId: `media-ref:${sha256(`${ref.sourcePath}|${ref.field}|${ref.value}`).slice(0, 16)}`,
    sourcePath: ref.sourcePath,
    locale: ref.locale,
    slug: ref.slug,
    field: ref.field,
    value: ref.value,
    displayValue: redactValue(ref.value),
    altText: ref.altText,
    caption: ref.caption,
    creditText: ref.creditText,
    copyrightNotice: ref.copyrightNotice,
    creator: ref.creator,
    license: ref.license,
    acquireLicensePage: ref.acquireLicensePage,
    declaredType: ref.declaredType,
    extension: safeExtension(ref.value),
  };
}

function altApplicable(ref: MediaReference): boolean {
  return ref.field === 'heroImage' || ref.field.startsWith('intermediateNodes[');
}

function attributionApplicable(ref: MediaReference): boolean {
  return Boolean(
    ref.creditText ||
    ref.copyrightNotice ||
    ref.creator ||
    ref.license ||
    ref.acquireLicensePage ||
    ref.caption,
  );
}

function classifyReference(ref: MediaReference, rootDir: string): MediaInventoryEntry {
  const entry = baseEntry(ref);
  const value = ref.value.trim();
  const findings: MediaFinding[] = [];

  let classification: MediaClassification;
  let scheme: string | undefined;
  let hostname: string | undefined;
  let urlPath: string | undefined;
  let queryPresent = false;
  let fragmentPresent = false;
  let normalizationKey: string | null = null;
  let local: ClassifiedLocal = {
    classification: 'relative-asset-path',
    localExists: false,
    localInsideRepo: false,
    symlink: false,
    findings: [],
  };

  if (!value) {
    classification = 'missing-reference';
    findings.push({
      code: 'missing-reference',
      severity: 'error',
      message: 'Media reference value is empty.',
    });
  } else if (
    [...value].some((character) => {
      const code = character.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    })
  ) {
    classification = 'invalid-reference';
    findings.push({
      code: 'invalid-reference',
      severity: 'error',
      message: 'Media reference contains control characters.',
    });
  } else if (/^data:/i.test(value)) {
    classification = 'data-uri';
    findings.push({
      code: 'embedded-data-uri',
      severity: 'warning',
      message: 'Embedded data URI has no local source file; no upload candidate generated.',
    });
  } else if (/^https?:\/\//i.test(value)) {
    classification = 'external-http-url';
    try {
      const u = new URL(value);
      scheme = u.protocol.toLowerCase();
      hostname = u.hostname.toLowerCase();
      urlPath = u.pathname || '/';
      queryPresent = Boolean(u.search);
      fragmentPresent = Boolean(u.hash);
      normalizationKey = normalizeExternalUrl(u);
      findings.push({
        code: 'external-not-fetched',
        severity: 'info',
        message:
          'External URL validated structurally; reachability, MIME type, and uniqueness are not verified offline.',
      });
      if (!u.hostname) throw new Error('missing host');
    } catch {
      classification = 'invalid-reference';
      normalizationKey = null;
      findings.push({
        code: 'invalid-url',
        severity: 'error',
        message: 'External URL is malformed.',
      });
    }
  } else if (/^\/\//.test(value)) {
    classification = 'ambiguous-reference';
    findings.push({
      code: 'ambiguous-protocol-relative',
      severity: 'warning',
      message:
        'Protocol-relative reference is ambiguous (external URL vs absolute path); not resolved.',
    });
  } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    classification = 'unsupported-scheme';
    scheme = value.slice(0, value.indexOf(':')).toLowerCase();
    findings.push({
      code: 'unsupported-scheme',
      severity: 'error',
      message: `Scheme "${scheme}" is not a supported media reference.`,
    });
  } else {
    local = classifyLocalReference(ref, rootDir);
    classification = local.classification;
    findings.push(...local.findings);
    if (local.localExists && local.localInsideRepo) {
      normalizationKey = `repo:${local.localPath}`;
    }
  }

  if (altApplicable(ref) && !ref.altText) {
    findings.push({
      code: 'missing-alt-text',
      severity: 'warning',
      message: 'Image has no source alt text; alt text is never inferred.',
    });
  }
  if (attributionApplicable(ref)) {
    const missing: string[] = [];
    if (!ref.creditText) missing.push('creditText');
    if (!ref.creator) missing.push('creator');
    if (!ref.copyrightNotice) missing.push('copyrightNotice');
    if (missing.length > 0) {
      findings.push({
        code: 'incomplete-attribution',
        severity: 'warning',
        message: `Owner declares attribution metadata but these fields are absent: ${missing.join(', ')}.`,
      });
    }
  }

  const localVerified =
    classification === 'local-repo-asset' &&
    local.localExists &&
    local.localInsideRepo &&
    Boolean(local.sha256) &&
    !findings.some((f) => f.severity === 'error');
  const uploadReady = localVerified;
  const requiresControlledRetrieval =
    classification === 'external-http-url' ||
    (classification === 'relative-asset-path' && !local.localExists) ||
    (classification === 'absolute-local-path' && !local.localExists);

  return {
    ...entry,
    classification,
    scheme,
    hostname,
    urlPath,
    queryPresent,
    fragmentPresent,
    localPath: local.localPath,
    localExists: local.localExists,
    localInsideRepo: local.localInsideRepo,
    symlink: local.symlink,
    symlinkTarget: local.symlinkTarget,
    symlinkTargetInsideRepo: local.symlinkTargetInsideRepo,
    sizeBytes: local.sizeBytes,
    sha256: local.sha256,
    normalizationKey,
    findings: findings.sort((a, b) => a.code.localeCompare(b.code)),
    duplicateGroupIds: [],
    uploadReady,
    requiresControlledRetrieval,
    proposedR2Key:
      uploadReady && local.sha256
        ? `${R2_PREFIX}${local.sha256}${entry.extension ? `.${entry.extension}` : ''}`
        : undefined,
    emdashMediaId: null,
  };
}

function makeGroup(
  kind: MediaDuplicateKind,
  /** Unredacted grouping identity; never written to human-readable output. */
  identity: string,
  /** Redacted display key safe for reports. */
  displayKey: string,
  entries: MediaInventoryEntry[],
  evidence: string,
  mergeable: boolean,
): MediaDuplicateGroup {
  return {
    groupId: `dup:${kind}:${sha256(identity).slice(0, 16)}`,
    kind,
    key: displayKey,
    referenceIds: entries.map((e) => e.referenceId).sort(),
    sourcePaths: [...new Set(entries.map((e) => e.sourcePath))].sort(),
    values: [...new Set(entries.map((e) => e.displayValue))].sort(),
    evidence,
    mergeable,
  };
}

function groupBy<T>(items: T[], keyOf: (item: T) => string | null): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    if (!key) continue;
    const arr = map.get(key) ?? [];
    arr.push(item);
    map.set(key, arr);
  }
  return map;
}

export function buildDuplicateGroups(entries: MediaInventoryEntry[]): MediaDuplicateGroup[] {
  const groups: MediaDuplicateGroup[] = [];

  for (const [key, items] of groupBy(entries, (e) => `${e.sourcePath}|${e.field}|${e.value}`)) {
    if (items.length < 2) continue;
    groups.push(
      makeGroup(
        'exact-duplicate-reference',
        key,
        key,
        items,
        'Identical source record, field, and verbatim value repeated.',
        false,
      ),
    );
  }

  for (const [key, items] of groupBy(entries, (e) =>
    e.classification === 'external-http-url' ? e.value : null,
  )) {
    if (items.length < 2) continue;
    groups.push(
      makeGroup(
        'repeated-url',
        key,
        redactValue(key),
        items,
        'Same verbatim external URL referenced more than once.',
        true,
      ),
    );
  }

  for (const [key, items] of groupBy(entries, (e) =>
    e.classification === 'external-http-url' ? e.normalizationKey : null,
  )) {
    if (items.length < 2) continue;
    if (new Set(items.map((e) => e.value)).size < 2) continue;
    groups.push(
      makeGroup(
        'normalized-url-equivalent',
        key,
        redactValue(key),
        items,
        'Different raw URLs normalize to the same scheme/host/port/path/query after documented normalization.',
        true,
      ),
    );
  }

  for (const [key, items] of groupBy(entries, (e) =>
    e.classification === 'local-repo-asset' && e.sha256 ? `${e.sha256}:${e.sizeBytes ?? ''}` : null,
  )) {
    if (items.length < 2) continue;
    if (new Set(items.map((e) => e.localPath)).size < 2) continue;
    groups.push(
      makeGroup(
        'identical-local-file',
        key.slice(0, 16),
        key.slice(0, 16),
        items,
        'Distinct repository paths contain byte-identical files (SHA-256 + size).',
        true,
      ),
    );
  }

  const basenameKey = (e: MediaInventoryEntry): string | null => {
    if (!e.extension) return null;
    const source = e.classification === 'local-repo-asset' && e.localPath ? e.localPath : e.value;
    const base = (source.split('?')[0]?.split('#')[0] ?? '').split('/').pop() ?? '';
    return base ? base.toLowerCase() : null;
  };
  const identityKey = (e: MediaInventoryEntry): string =>
    `${e.normalizationKey ?? e.value}|${e.sha256 ?? ''}`;
  for (const [key, items] of groupBy(entries, basenameKey)) {
    if (items.length < 2) continue;
    if (new Set(items.map(identityKey)).size < 2) continue;
    groups.push(
      makeGroup(
        'unproven-similarity',
        key,
        key,
        items,
        'Same filename/extension but different URL, path, or hash; similarity is unproven.',
        false,
      ),
    );
  }

  return groups.sort((a, b) => a.kind.localeCompare(b.kind) || a.groupId.localeCompare(b.groupId));
}

function buildTotals(
  entries: MediaInventoryEntry[],
  groups: MediaDuplicateGroup[],
): MediaInventoryTotals {
  const byClassification: Record<string, number> = {};
  const byField: Record<string, number> = {};
  for (const e of entries) {
    byClassification[e.classification] = (byClassification[e.classification] ?? 0) + 1;
    byField[e.field] = (byField[e.field] ?? 0) + 1;
  }
  const external = entries.filter((e) => e.classification === 'external-http-url');
  const local = entries.filter((e) => e.classification === 'local-repo-asset');
  const missingAlt = entries.filter((e) => e.findings.some((f) => f.code === 'missing-alt-text'));
  const missingAttribution = entries.filter((e) =>
    e.findings.some((f) => f.code === 'incomplete-attribution'),
  );
  return {
    totalReferences: entries.length,
    byClassification,
    byField,
    uniqueExternalUrls: new Set(external.map((e) => e.value)).size,
    uniqueNormalizedExternalUrls: new Set(
      external.map((e) => e.normalizationKey).filter((k): k is string => Boolean(k)),
    ).size,
    uniqueLocalAssets: new Set(local.map((e) => e.localPath)).size,
    duplicateReferenceGroups: groups.filter((g) => g.kind !== 'unproven-similarity').length,
    identicalLocalAssetGroups: groups.filter((g) => g.kind === 'identical-local-file').length,
    missingLocalAssets: new Set(
      entries
        .filter(
          (e) =>
            (e.classification === 'relative-asset-path' ||
              e.classification === 'absolute-local-path') &&
            !e.localExists,
        )
        .map((e) => e.value),
    ).size,
    invalidReferences: byClassification['invalid-reference'] ?? 0,
    unsupportedReferences: byClassification['unsupported-scheme'] ?? 0,
    dataUriReferences: byClassification['data-uri'] ?? 0,
    ambiguousReferences: byClassification['ambiguous-reference'] ?? 0,
    missingAltText: missingAlt.length,
    missingAttribution: missingAttribution.length,
    uploadReady: entries.filter((e) => e.uploadReady).length,
    requiresControlledRetrieval: entries.filter((e) => e.requiresControlledRetrieval).length,
    proposedR2Keys: new Set(
      entries.map((e) => e.proposedR2Key).filter((k): k is string => Boolean(k)),
    ).size,
    emdashMediaIdsAssigned: 0,
    externalUrlsFetched: 0,
  };
}

function buildUploadManifest(entries: MediaInventoryEntry[]): MediaUploadManifest {
  const manifestEntries: MediaUploadManifestEntry[] = entries.map((e) => {
    const blockers = e.findings
      .filter((f) => f.severity === 'error' || f.code === 'local-asset-missing')
      .map((f) => f.code);
    const status: MediaUploadManifestEntry['status'] = e.uploadReady
      ? 'ready'
      : e.requiresControlledRetrieval
        ? 'requires-controlled-retrieval'
        : 'blocked';
    return {
      referenceId: e.referenceId,
      sourcePath: e.sourcePath,
      locale: e.locale,
      slug: e.slug,
      field: e.field,
      displayValue: e.displayValue,
      classification: e.classification,
      status,
      uploadReady: e.uploadReady,
      requiresControlledRetrieval: e.requiresControlledRetrieval,
      proposedR2Key: e.proposedR2Key ?? null,
      sha256: e.sha256 ?? null,
      sizeBytes: e.sizeBytes ?? null,
      extension: e.extension ?? null,
      blockers: [...new Set(blockers)].sort(),
      emdashMediaId: null,
    };
  });
  const ready = manifestEntries.filter((e) => e.status === 'ready');
  return {
    version: 1,
    generatedAt: 'deterministic',
    stage: '3d3-media-inventory',
    emdashVersion: '1.8.0',
    storage: {
      provider: 'r2',
      bucket: null,
      prefix: R2_PREFIX,
      keyStrategy: 'content-addressed: media/<sha256>[.<safe-extension>]',
      note: 'Keys are deterministic upload proposals only. No upload performed and no EmDash media ID assigned.',
    },
    entries: manifestEntries,
    totals: {
      references: manifestEntries.length,
      ready: ready.length,
      requiresControlledRetrieval: manifestEntries.filter(
        (e) => e.status === 'requires-controlled-retrieval',
      ).length,
      blocked: manifestEntries.filter((e) => e.status === 'blocked').length,
      uniqueProposedKeys: new Set(ready.map((e) => e.proposedR2Key)).size,
      emdashMediaIdsAssigned: 0,
    },
  };
}

function buildReport(
  entries: MediaInventoryEntry[],
  groups: MediaDuplicateGroup[],
  totals: MediaInventoryTotals,
  uploadManifest: MediaUploadManifest,
): MediaInventoryReport {
  const diagnostics: Diagnostic[] = [];
  for (const e of entries) {
    for (const f of e.findings) {
      diagnostics.push({
        sourcePath: e.sourcePath,
        locale: e.locale,
        slug: e.slug,
        construct: `media-${f.code}`,
        location: e.field,
        severity: f.severity,
        reason: f.message,
        remediation:
          f.severity === 'error'
            ? 'Fix the source reference; do not guess a replacement.'
            : 'Resolve in a controlled upload/curation stage with verified evidence.',
      });
    }
  }
  diagnostics.sort((a, b) =>
    (a.sourcePath + a.construct + (a.location ?? '') + a.reason).localeCompare(
      b.sourcePath + b.construct + (b.location ?? '') + b.reason,
    ),
  );

  const missingAltText = entries
    .filter((e) => e.findings.some((f) => f.code === 'missing-alt-text'))
    .map((e) => ({
      referenceId: e.referenceId,
      sourcePath: e.sourcePath,
      field: e.field,
      value: e.displayValue,
    }));
  const missingAttribution = entries
    .filter((e) => e.findings.some((f) => f.code === 'incomplete-attribution'))
    .map((e) => {
      const declared = [
        e.creditText ? 'creditText' : null,
        e.creator ? 'creator' : null,
        e.copyrightNotice ? 'copyrightNotice' : null,
        e.license ? 'license' : null,
        e.acquireLicensePage ? 'acquireLicensePage' : null,
        e.caption ? 'caption' : null,
      ].filter((v): v is string => Boolean(v));
      const missing = ['creditText', 'creator', 'copyrightNotice'].filter(
        (f) => !(e as unknown as Record<string, unknown>)[f],
      );
      return {
        referenceId: e.referenceId,
        sourcePath: e.sourcePath,
        field: e.field,
        declared,
        missing,
      };
    });
  const unresolvedReferences = entries
    .filter((e) => !e.uploadReady)
    .map((e) => ({
      referenceId: e.referenceId,
      sourcePath: e.sourcePath,
      field: e.field,
      displayValue: e.displayValue,
      classification: e.classification,
      reasons: e.findings.map((f) => f.code).sort(),
    }));

  const classifications = (Object.keys(totals.byClassification) as MediaClassification[])
    .map((classification) => ({ classification, count: totals.byClassification[classification] }))
    .sort((a, b) => a.classification.localeCompare(b.classification));

  return {
    version: 1,
    generatedAt: 'deterministic',
    stage: '3d3-media-inventory',
    emdashVersion: '1.8.0',
    normalizationRules: MEDIA_NORMALIZATION_RULES,
    totals,
    classifications,
    duplicateGroups: groups,
    missingMetadata: { missingAltText, missingAttribution },
    unresolvedReferences,
    diagnostics,
    emdashCompatibility: {
      version: '1.8.0',
      r2KeyIsNotMediaId: true,
      mediaIdsAssigned: 0,
      fieldTargets: {
        heroImage: 'contentCreateBody.data.featured_image (media reference; not emitted offline)',
        avatar: 'bylineCreateBody.avatarMediaId (media ID; not emitted offline)',
        authorImage: 'no verified EmDash posts field mapping',
        inlineImage: 'Portable Text image node (schema unverified)',
      },
      note: 'Offline inventory only. R2 keys are upload proposals, not EmDash media IDs. No upload, fetch, or remote write performed.',
    },
    uploadManifestTotals: uploadManifest.totals,
    importPlanImpact: null,
  };
}

export function buildMediaInventory(refs: MediaReference[], rootDir: string): MediaInventoryResult {
  const sorted = [...refs].sort((a, b) =>
    (a.sourcePath + a.field + a.value).localeCompare(b.sourcePath + b.field + b.value),
  );
  const entries = sorted.map((ref) => classifyReference(ref, rootDir));
  const duplicateGroups = buildDuplicateGroups(entries);
  const groupsByRef = new Map<string, string[]>();
  for (const g of duplicateGroups) {
    for (const id of g.referenceIds) {
      groupsByRef.set(id, [...(groupsByRef.get(id) ?? []), g.groupId].sort());
    }
  }
  for (const e of entries) e.duplicateGroupIds = groupsByRef.get(e.referenceId) ?? [];

  const totals = buildTotals(entries, duplicateGroups);
  const uploadManifest = buildUploadManifest(entries);
  const inventory: MediaInventory = {
    version: 1,
    generatedAt: 'deterministic',
    stage: '3d3-media-inventory',
    emdashVersion: '1.8.0',
    normalizationRules: MEDIA_NORMALIZATION_RULES,
    entries,
    totals,
  };
  const report = buildReport(entries, duplicateGroups, totals, uploadManifest);
  return { inventory, report, uploadManifest, duplicateGroups };
}

export function renderMediaInventoryReportMd(report: MediaInventoryReport): string {
  const t = report.totals;
  const lines: string[] = [];
  lines.push('# EmDash Stage 3D-3 Media Inventory Report', '');
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(`- EmDash version (evidence): ${report.emdashVersion}`);
  lines.push(`- Stage: ${report.stage}`);
  lines.push('- Offline only: no fetch, no upload, no R2 write, no EmDash media ID assignment.');
  lines.push('');
  lines.push('## Totals', '');
  lines.push(`- Media references: ${t.totalReferences}`);
  lines.push(`- Unique external URLs (verbatim): ${t.uniqueExternalUrls}`);
  lines.push(`- Unique normalized external URLs: ${t.uniqueNormalizedExternalUrls}`);
  lines.push(`- Unique local assets: ${t.uniqueLocalAssets}`);
  lines.push(`- Duplicate reference groups: ${t.duplicateReferenceGroups}`);
  lines.push(`- Identical local asset groups: ${t.identicalLocalAssetGroups}`);
  lines.push(`- Missing local assets (unique): ${t.missingLocalAssets}`);
  lines.push(`- Invalid references: ${t.invalidReferences}`);
  lines.push(`- Unsupported schemes: ${t.unsupportedReferences}`);
  lines.push(`- Data URIs: ${t.dataUriReferences}`);
  lines.push(`- Ambiguous references: ${t.ambiguousReferences}`);
  lines.push(`- Missing alt text: ${t.missingAltText}`);
  lines.push(`- Missing attribution (applicable): ${t.missingAttribution}`);
  lines.push(`- Upload-ready references: ${t.uploadReady}`);
  lines.push(`- Assets needing controlled retrieval: ${t.requiresControlledRetrieval}`);
  lines.push(`- Proposed R2 keys (unique): ${t.proposedR2Keys}`);
  lines.push(`- EmDash media IDs assigned: ${t.emdashMediaIdsAssigned}`);
  lines.push(`- External URLs fetched: ${t.externalUrlsFetched}`);
  lines.push('');
  lines.push('## Classification', '');
  for (const c of report.classifications) lines.push(`- ${c.classification}: ${c.count}`);
  lines.push('');
  lines.push('## By field', '');
  for (const [k, v] of Object.entries(t.byField).sort((a, b) => b[1] - a[1]))
    lines.push(`- ${k}: ${v}`);
  lines.push('');
  lines.push('## Duplicate groups', '');
  if (report.duplicateGroups.length === 0) lines.push('- none');
  for (const g of report.duplicateGroups) {
    lines.push(
      `- [${g.kind}] ${g.key} refs=${g.referenceIds.length} mergeable=${g.mergeable} — ${g.evidence}`,
    );
  }
  lines.push('');
  lines.push('## Missing metadata', '');
  lines.push(`- Missing alt text: ${report.missingMetadata.missingAltText.length}`);
  for (const m of report.missingMetadata.missingAltText)
    lines.push(`  - ${m.sourcePath} ${m.field} ${m.value}`);
  lines.push(
    `- Missing attribution (applicable): ${report.missingMetadata.missingAttribution.length}`,
  );
  for (const m of report.missingMetadata.missingAttribution)
    lines.push(
      `  - ${m.sourcePath} ${m.field} declared=${m.declared.join(',') || 'none'} missing=${m.missing.join(',')}`,
    );
  lines.push('');
  lines.push('## Unresolved references', '');
  lines.push(`- Total: ${report.unresolvedReferences.length}`);
  for (const u of report.unresolvedReferences)
    lines.push(
      `  - [${u.classification}] ${u.sourcePath} ${u.field} ${u.displayValue} (${u.reasons.join(', ') || 'no blockers'})`,
    );
  lines.push('');
  lines.push('## EmDash compatibility', '');
  lines.push(`- R2 key is not an EmDash media ID: ${report.emdashCompatibility.r2KeyIsNotMediaId}`);
  lines.push(`- Media IDs assigned: ${report.emdashCompatibility.mediaIdsAssigned}`);
  for (const [k, v] of Object.entries(report.emdashCompatibility.fieldTargets))
    lines.push(`- ${k}: ${v}`);
  lines.push(`- ${report.emdashCompatibility.note}`);
  lines.push('');
  lines.push('## Normalization rules', '');
  for (const r of report.normalizationRules) lines.push(`- ${r}`);
  lines.push('');
  if (report.importPlanImpact) {
    const i = report.importPlanImpact;
    lines.push('## Import plan diagnostic impact (before/after)', '');
    lines.push(`- Media references: ${i.mediaReferences}`);
    lines.push(`- Media diagnostics before: ${i.mediaDiagnosticsBefore}`);
    lines.push(`- Media diagnostics after: ${i.mediaDiagnosticsAfter}`);
    lines.push(`- Media diagnostics resolved: ${i.mediaDiagnosticsResolved}`);
    lines.push(`- Total unresolved diagnostics before: ${i.totalUnresolvedDiagnosticsBefore}`);
    lines.push(`- Total unresolved diagnostics after: ${i.totalUnresolvedDiagnosticsAfter}`);
    lines.push(`- Eligible ready before: ${i.eligibleReadyBefore}`);
    lines.push(`- Eligible ready after: ${i.eligibleReadyAfter}`);
    lines.push(`- Upload ready: ${i.uploadReady}`);
    lines.push(`- Needs controlled retrieval: ${i.requiresControlledRetrieval}`);
    lines.push(`- Import ready after: ${i.importReadyAfter}`);
    lines.push('');
  }
  return lines.join('\n');
}

export function serializeMediaDeterministic(value: unknown): string {
  return stableStringify(value);
}
