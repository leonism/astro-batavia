import type { Diagnostic, NormalizedAuthor, NormalizedPost } from '../types.js';

export type ImportTarget = 'emdash';

export interface ImportIdempotency {
  /** Stable key derived from sourceId + sourceHash + adapter version. */
  key: string;
  sourceId: string;
  sourceHash: string;
  adapter: 'emdash-stage-3b/v1';
}

export interface SourceDestinationMapping {
  sourceId: string;
  sourcePath: string;
  sourceHash: string;
  contentType: 'post' | 'author';
  targetCollection?: 'posts';
  targetKind: 'content' | 'byline-profile';
  /** Deterministic local id for plan only; not a remote EmDash ID. */
  plannedRecordId: string;
  idempotencyKey: string;
}

export interface EmDashPostCreatePayload {
  // Verified against emdash@1.8.0 contentCreateBody schema (openapi bundle / entry-lock-*.mjs)
  data: Record<string, unknown>;
  slug?: string | null;
  status?: 'draft';
  locale?: string;
  seo?: {
    title?: string | null;
    description?: string | null;
    image?: string | null;
    canonical?: string | null;
    noIndex?: boolean;
  };
  taxonomies?: Record<string, string[]>;
  publishedAt?: string | null;
  createdAt?: string | null;
}

export interface EmDashBylineCreatePayload {
  // Verified against emdash@1.8.0 bylineCreateBody schema shape (offline mapping only)
  slug: string;
  displayName: string;
  bio?: string | null;
  avatarMediaId?: string | null;
  websiteUrl?: string | null;
  isGuest?: boolean;
  locale?: string;
}

export interface PlannedRecord {
  sourceId: string;
  sourcePath: string;
  contentType: 'post' | 'author';
  eligibility: 'eligible' | 'excluded' | 'unsupported';
  reason?: string;
  idempotency: ImportIdempotency;
  mapping: SourceDestinationMapping;
  payload?: EmDashPostCreatePayload | EmDashBylineCreatePayload;
  unresolved: Diagnostic[];
  preserved: Record<string, unknown>;
}

export interface ImportPlan {
  version: 1;
  generatedAt: 'deterministic';
  target: {
    name: ImportTarget;
    emdashVersion: '1.8.0';
    evidence: string[];
  };
  records: PlannedRecord[];
}

export interface ImportReport {
  totals: {
    discovered: number;
    eligible: number;
    eligibleWithUnresolved: number;
    eligibleReady: number;
    excluded: number;
    unsupported: number;
    postsEligible: number;
    authorsEligible: number;
    blockedBySource: number;
    unresolvedFields: number;
    translationCandidatesUnverified: number;
  };
  diagnostics: Diagnostic[];
  records: Array<{
    sourcePath: string;
    sourceId: string;
    contentType: 'post' | 'author';
    eligibility: PlannedRecord['eligibility'];
    hasUnresolved: boolean;
    requiresExternalResolution: boolean;
    /** Always false in offline Stage 3B.1: no remote identity/media/translation resolution performed. */
    importReady: boolean;
    reason?: string;
    idempotencyKey: string;
  }>;
}
