import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMdx from 'remark-mdx';
import { visit } from 'unist-util-visit';
import type {
  Root,
  Content,
  PhrasingContent,
  ListItem,
  Paragraph,
  Heading,
  Blockquote,
  List,
} from 'mdast';
import type {
  Diagnostic,
  IntermediateMigrationNode,
  MigrationBodyNode,
  PortableTextBlock,
  PortableTextMarkDef,
  PortableTextSpan,
  VerifiedPortableTextNode,
} from './types.js';
import { makeKeyFactory } from './utils.js';

interface ConvertResult {
  verifiedPortableText: VerifiedPortableTextNode[];
  intermediateNodes: IntermediateMigrationNode[];
  diagnostics: Diagnostic[];
  blocked: boolean;
}

export function convertBodyToPortableText(
  markdown: string,
  opts: { sourcePath: string; locale?: string; slug?: string; extension: '.md' | '.mdx' },
): ConvertResult {
  const diagnostics: Diagnostic[] = [];
  const key = makeKeyFactory('k');
  const markKey = makeKeyFactory('m');

  // secondary guard for constructs that may parse as plain text without dedicated plugins
  if (/\$\$[\s\S]+?\$\$|(^|[^\\])\$[^\n$]+\$/.test(markdown)) {
    addDiag(
      diagnostics,
      opts,
      'math-suspected',
      'error',
      'Math-like syntax detected; math conversion not supported.',
      undefined,
      'Remove math or convert manually.',
    );
  }
  if (/\[\^[^\]]+\]/.test(markdown) || /^\[\^[^\]]+\]:/m.test(markdown)) {
    addDiag(
      diagnostics,
      opts,
      'footnote-suspected',
      'error',
      'Footnote syntax detected; footnote conversion not supported.',
      undefined,
      'Inline footnote content manually.',
    );
  }

  const parser = unified().use(remarkParse).use(remarkGfm).use(remarkFrontmatter, ['yaml']);
  if (opts.extension === '.mdx') parser.use(remarkMdx);
  let tree: Root;
  try {
    tree = parser.parse(markdown) as Root;
  } catch (err) {
    diagnostics.push({
      sourcePath: opts.sourcePath,
      locale: opts.locale,
      slug: opts.slug,
      construct: 'markdown-parse',
      severity: 'error',
      reason: `AST parse failed: ${err instanceof Error ? err.message : String(err)}`,
      remediation: 'Fix Markdown/MDX syntax or remove unsupported construct.',
    });
    return {
      verifiedPortableText: [],
      intermediateNodes: [
        {
          _type: 'intermediate.rawBody',
          _key: key(),
          source: markdown,
          originalConstruct: 'raw-body',
          verifiedEmDashSchema: false,
          reason: 'AST parse failed; original body preserved for manual recovery.',
        },
      ],
      diagnostics,
      blocked: true,
    };
  }

  // detect unsupported/problem constructs
  visit(tree as any, (node: any) => {
    const t = node?.type as string | undefined;
    if (!t) return;
    if (t === 'mdxjsEsm')
      addDiag(
        diagnostics,
        opts,
        'mdx-import/export',
        'error',
        'MDX import/export is not convertible to Portable Text',
        node,
        'Move logic out of content or convert manually.',
      );
    if (t === 'mdxJsxFlowElement' || t === 'mdxJsxTextElement')
      addDiag(
        diagnostics,
        opts,
        'mdx-jsx',
        'error',
        `MDX JSX element <${node.name ?? 'unknown'}> is not convertible`,
        node,
        'Replace with supported Markdown or a documented EmDash block.',
      );
    if (t === 'mdxFlowExpression' || t === 'mdxTextExpression')
      addDiag(
        diagnostics,
        opts,
        'mdx-expression',
        'error',
        'MDX expression is not convertible',
        node,
        'Remove expression or precompute value into frontmatter/content.',
      );
    if (t === 'html')
      addDiag(
        diagnostics,
        opts,
        'raw-html',
        'error',
        'Raw HTML is not safely convertible',
        node,
        'Convert to Markdown/Portable Text equivalent.',
      );
    if (t === 'table')
      addDiag(
        diagnostics,
        opts,
        'table',
        'error',
        'Table conversion not verified against EmDash schema',
        node,
        'Convert table manually to supported Portable Text representation.',
      );
    if (t === 'footnoteDefinition' || t === 'footnoteReference')
      addDiag(
        diagnostics,
        opts,
        'footnote',
        'error',
        'Footnote conversion not supported',
        node,
        'Inline footnote content manually.',
      );
    if (t === 'imageReference' || t === 'linkReference' || t === 'definition')
      addDiag(
        diagnostics,
        opts,
        'reference-link',
        'error',
        'Reference-style link/image/definition not supported by converter',
        node,
        'Convert to inline link/image.',
      );
    if (t === 'math' || t === 'inlineMath')
      addDiag(
        diagnostics,
        opts,
        'math',
        'error',
        'Math is not supported',
        node,
        'Replace with supported representation.',
      );
  });

  const body: MigrationBodyNode[] = [];
  for (const node of tree.children as Content[]) {
    convertBlock(node, body, diagnostics, opts, key, markKey);
  }

  const blocked = diagnostics.some((d) => d.severity === 'error');
  const verifiedPortableText = body.filter(
    (n): n is VerifiedPortableTextNode => n._type === 'block' || n._type === 'code',
  );
  const intermediateNodes = body.filter((n): n is IntermediateMigrationNode =>
    n._type.startsWith('intermediate.'),
  );
  return { verifiedPortableText, intermediateNodes, diagnostics, blocked };
}

function addDiag(
  diagnostics: Diagnostic[],
  opts: { sourcePath: string; locale?: string; slug?: string },
  construct: string,
  severity: 'error' | 'warning' | 'info',
  reason: string,
  node: any,
  remediation?: string,
) {
  const pos = node?.position?.start;
  diagnostics.push({
    sourcePath: opts.sourcePath,
    locale: opts.locale,
    slug: opts.slug,
    construct,
    location: pos ? `line ${pos.line}, column ${pos.column}` : undefined,
    severity,
    reason,
    remediation,
  });
}

function convertBlock(
  node: Content,
  out: MigrationBodyNode[],
  diagnostics: Diagnostic[],
  opts: { sourcePath: string; locale?: string; slug?: string },
  key: () => string,
  markKey: () => string,
) {
  switch (node.type) {
    case 'paragraph': {
      const para = node as Paragraph;
      if (para.children.length === 1 && para.children[0].type === 'image') {
        const img = para.children[0] as any;
        addDiag(
          diagnostics,
          opts,
          'unverified-pt-image-reference',
          'error',
          'Image mapped to intermediate `imageReference` node; EmDash media/PT schema not verified in this repo.',
          node,
          'Verify EmDash image/media schema before import; original URL/path and alt preserved.',
        );
        out.push({
          _type: 'intermediate.imageReference',
          _key: key(),
          sourcePathOrUrl: String(img.url ?? ''),
          alt: img.alt ? String(img.alt) : undefined,
          originalConstruct: 'image',
          verifiedEmDashSchema: false,
        });
        return;
      }
      out.push(makeParagraph(para, 'normal', key, markKey, diagnostics, opts));
      return;
    }
    case 'heading':
      out.push(
        makeParagraphLike(
          (node as Heading).children,
          `h${(node as Heading).depth}`,
          key,
          markKey,
          diagnostics,
          opts,
          node,
        ),
      );
      return;
    case 'blockquote': {
      for (const child of (node as Blockquote).children) {
        if (child.type === 'paragraph')
          out.push(
            makeParagraph(child as Paragraph, 'blockquote', key, markKey, diagnostics, opts),
          );
        else convertBlock(child as Content, out, diagnostics, opts, key, markKey); // will flag if unsupported
      }
      return;
    }
    case 'list':
      convertList(node as List, out, diagnostics, opts, key, markKey, 1);
      return;
    case 'code': {
      // EmDash 1.8.0 supports code PT node {_type:'code', language?, code}.
      // Verified: dist/portable-text-*.mjs parser/serializer + src/components/Code.astro content renderer (ui.d.mts).
      // Admin block-editor UI rendering not separately verified from minified bundle.
      const codeNode: any = node;
      if (typeof codeNode.value !== 'string') {
        addDiag(
          diagnostics,
          opts,
          'unsupported-code-block',
          'error',
          'Code block value is not a string; cannot convert safely.',
          node,
          'Keep document blocked until source code block is valid.',
        );
        out.push({
          _type: 'intermediate.codeBlock',
          _key: key(),
          language: codeNode.lang || undefined,
          code: String(codeNode.value ?? ''),
          source: String(codeNode.value ?? ''),
          originalConstruct: 'code',
          verifiedEmDashSchema: false,
        });
        return;
      }
      if (codeNode.meta) {
        // meta not represented in verified EmDash code schema; block to avoid loss.
        addDiag(
          diagnostics,
          opts,
          'unsupported-code-block-meta',
          'error',
          'Code fence meta is not representable in verified EmDash code block schema; blocked to avoid metadata loss.',
          node,
          'Remove meta or extend verified schema mapping before import.',
        );
        out.push({
          _type: 'intermediate.codeBlock',
          _key: key(),
          language: codeNode.lang || undefined,
          code: codeNode.value,
          source: codeNode.value,
          originalConstruct: 'code',
          verifiedEmDashSchema: false,
        });
        return;
      }
      const block: any = { _type: 'code', _key: key(), code: codeNode.value };
      if (codeNode.lang) block.language = codeNode.lang;
      out.push(block);
      return;
    }
    case 'thematicBreak':
      addDiag(
        diagnostics,
        opts,
        'thematic-break',
        'warning',
        'Thematic break has no direct Portable Text mapping; preserved as --- paragraph',
        node,
        'Review rendered output.',
      );
      out.push(makeTextBlock('---', 'normal', key));
      return;
    case 'image': {
      const img = node as any;
      addDiag(
        diagnostics,
        opts,
        'unverified-pt-image-reference',
        'error',
        'Image mapped to custom `imageReference` node; EmDash target schema not verified in this repo.',
        node,
        'Verify EmDash image schema before import; original URL/alt preserved in node.',
      );
      out.push({
        _type: 'intermediate.imageReference',
        _key: key(),
        sourcePathOrUrl: String(img.url ?? ''),
        alt: img.alt ? String(img.alt) : undefined,
        originalConstruct: 'image',
        verifiedEmDashSchema: false,
      });
      return;
    }
    case 'html':
    case 'table':
    case 'mdxjsEsm':
    case 'mdxJsxFlowElement':
    case 'mdxFlowExpression':
      // already diagnosed
      return;
    default:
      addDiag(
        diagnostics,
        opts,
        `unsupported-${node.type}`,
        'error',
        `Unsupported block construct: ${node.type}`,
        node,
        'Convert manually.',
      );
      return;
  }
}

function convertList(
  list: List,
  out: MigrationBodyNode[],
  diagnostics: Diagnostic[],
  opts: { sourcePath: string; locale?: string; slug?: string },
  key: () => string,
  markKey: () => string,
  level: number,
) {
  const itemType = list.ordered ? 'number' : 'bullet';
  for (const item of list.children as ListItem[]) {
    if ((item as any).checked === true || (item as any).checked === false) {
      addDiag(
        diagnostics,
        opts,
        'gfm-task-list',
        'error',
        'GFM task-list checkbox state is not preserved by Portable Text conversion.',
        item,
        'Convert task list manually.',
      );
    }
    let paraDone = false;
    for (const child of item.children as Content[]) {
      if (child.type === 'paragraph' && !paraDone) {
        const block = makeParagraph(child as Paragraph, 'normal', key, markKey, diagnostics, opts);
        block.listItem = itemType;
        block.level = level;
        out.push(block);
        paraDone = true;
      } else if (child.type === 'list') {
        convertList(child as List, out, diagnostics, opts, key, markKey, level + 1);
      } else if (child.type === 'paragraph') {
        // extra paragraph in list item
        const block = makeParagraph(child as Paragraph, 'normal', key, markKey, diagnostics, opts);
        block.listItem = itemType;
        block.level = level;
        out.push(block);
      } else {
        addDiag(
          diagnostics,
          opts,
          `list-child-${child.type}`,
          'error',
          `Unsupported list item child: ${child.type}`,
          child,
          'Simplify list item content.',
        );
      }
    }
    if (!paraDone && item.children.length === 0) {
      out.push({
        _type: 'block',
        _key: key(),
        style: 'normal',
        listItem: itemType,
        level,
        markDefs: [],
        children: [{ _type: 'span', _key: key(), text: '', marks: [] }],
      });
    }
  }
}

function makeParagraph(
  node: Paragraph,
  style: string,
  key: () => string,
  markKey: () => string,
  diagnostics: Diagnostic[],
  opts: { sourcePath: string; locale?: string; slug?: string },
): PortableTextBlock {
  return makeParagraphLike(
    node.children as PhrasingContent[],
    style,
    key,
    markKey,
    diagnostics,
    opts,
    node,
  );
}

function makeParagraphLike(
  children: PhrasingContent[],
  style: string,
  key: () => string,
  markKey: () => string,
  diagnostics: Diagnostic[],
  opts: { sourcePath: string; locale?: string; slug?: string },
  node: any,
): PortableTextBlock {
  const markDefs: PortableTextMarkDef[] = [];
  const spans: PortableTextSpan[] = [];
  flattenInline(children, [], markDefs, spans, key, markKey, diagnostics, opts, node);
  if (spans.length === 0) spans.push({ _type: 'span', _key: key(), text: '', marks: [] });
  return { _type: 'block', _key: key(), style, markDefs, children: spans };
}

function flattenInline(
  nodes: PhrasingContent[],
  marks: string[],
  markDefs: PortableTextMarkDef[],
  out: PortableTextSpan[],
  key: () => string,
  markKey: () => string,
  diagnostics: Diagnostic[],
  opts: { sourcePath: string; locale?: string; slug?: string },
  parentNode: any,
) {
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        out.push({
          _type: 'span',
          _key: key(),
          text: node.value ?? '',
          marks: marks.length ? [...marks] : [],
        });
        break;
      case 'strong':
        flattenInline(
          node.children as PhrasingContent[],
          [...marks, 'strong'],
          markDefs,
          out,
          key,
          markKey,
          diagnostics,
          opts,
          node,
        );
        break;
      case 'emphasis':
        flattenInline(
          node.children as PhrasingContent[],
          [...marks, 'em'],
          markDefs,
          out,
          key,
          markKey,
          diagnostics,
          opts,
          node,
        );
        break;
      case 'inlineCode':
        out.push({ _type: 'span', _key: key(), text: node.value ?? '', marks: [...marks, 'code'] });
        break;
      case 'link': {
        const defKey = markKey();
        markDefs.push({ _key: defKey, _type: 'link', href: (node as any).url ?? '' });
        flattenInline(
          node.children as PhrasingContent[],
          [...marks, defKey],
          markDefs,
          out,
          key,
          markKey,
          diagnostics,
          opts,
          node,
        );
        break;
      }
      case 'break':
        out.push({ _type: 'span', _key: key(), text: '\n', marks: marks.length ? [...marks] : [] });
        break;
      case 'image': {
        // inline image inside paragraph -> keep as text marker? no, would lose meaning
        addDiag(
          diagnostics,
          opts,
          'inline-image',
          'error',
          'Inline image inside text block needs manual handling',
          node,
          'Move image to its own block.',
        );
        break;
      }
      case 'mdxJsxTextElement':
      case 'mdxTextExpression':
      case 'html':
        // already diagnosed at tree level
        break;
      default:
        addDiag(
          diagnostics,
          opts,
          `unsupported-inline-${(node as any).type}`,
          'error',
          `Unsupported inline construct: ${(node as any).type}`,
          node,
          'Convert manually.',
        );
    }
  }
}

function makeTextBlock(text: string, style: string, key: () => string): PortableTextBlock {
  return {
    _type: 'block',
    _key: key(),
    style,
    markDefs: [],
    children: [{ _type: 'span', _key: key(), text, marks: [] }],
  };
}
