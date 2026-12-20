import { parse as parseYaml } from 'yaml';
import type { Diagnostic } from './types.js';

export interface FrontmatterResult {
  data: Record<string, unknown>;
  body: string;
  diagnostics: Diagnostic[];
}

export function parseFrontmatter(raw: string, sourcePath: string): FrontmatterResult {
  const diagnostics: Diagnostic[] = [];
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) {
    diagnostics.push({
      sourcePath,
      construct: 'frontmatter',
      severity: 'error',
      reason: 'Missing YAML frontmatter block',
      remediation: 'Add a leading --- YAML frontmatter block.',
    });
    return { data: {}, body: raw, diagnostics };
  }
  const yamlText = m[1] ?? '';
  const body = raw.slice(m[0].length);
  try {
    const parsed = parseYaml(yamlText);
    if (parsed == null) return { data: {}, body, diagnostics };
    if (typeof parsed !== 'object' || Array.isArray(parsed)) {
      diagnostics.push({
        sourcePath,
        construct: 'frontmatter',
        severity: 'error',
        reason: 'Frontmatter must be a YAML mapping/object',
      });
      return { data: {}, body, diagnostics };
    }
    return { data: parsed as Record<string, unknown>, body, diagnostics };
  } catch (err) {
    diagnostics.push({
      sourcePath,
      construct: 'frontmatter',
      severity: 'error',
      reason: `Invalid YAML frontmatter: ${err instanceof Error ? err.message : String(err)}`,
      remediation: 'Fix YAML syntax.',
    });
    return { data: {}, body, diagnostics };
  }
}
