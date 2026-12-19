type HastNode = {
  type: string;
  tagName?: string;
  properties?: Record<string, any>;
  children?: HastNode[];
  value?: string;
};

const SKIP_PRE_STYLE_PROPS = new Set([
  'background-color',
  'color',
  'overflow-x',
  'white-space',
  'word-wrap',
]);

const textNode = (value: string): HastNode => ({ type: 'text', value });

const element = (
  tagName: string,
  properties: Record<string, any> = {},
  children: HastNode[] = [],
): HastNode => ({ type: 'element', tagName, properties, children });

const getClassList = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') return value.split(/\s+/).filter(Boolean);
  return [];
};

const getTextContent = (node: HastNode): string => {
  if (node.type === 'text') return node.value ?? '';
  return (node.children ?? []).map(getTextContent).join('');
};

const normalizeStyle = (style: string): string => {
  const kept = style
    .split(';')
    .map((declaration) => declaration.trim())
    .filter(Boolean)
    .filter((declaration) => {
      const property = declaration.slice(0, declaration.indexOf(':')).trim().toLowerCase();
      return !SKIP_PRE_STYLE_PROPS.has(property);
    });
  kept.push('counter-reset:line 0');
  return kept.join(';');
};

const codeIcon = (kind: 'copy' | 'check'): HastNode =>
  element(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      ariaHidden: 'true',
      focusable: 'false',
      dataCopyIcon: kind,
    },
    kind === 'copy'
      ? [
          element('rect', { width: 14, height: 14, x: 8, y: 8, rx: 2, ry: 2 }),
          element('path', {
            d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
          }),
        ]
      : [element('path', { d: 'M20 6 9 17l-5-5' })],
  );

const getLineContents = (code: HastNode): HastNode[][] => {
  const lineElements = (code.children ?? []).filter(
    (child) =>
      child.type === 'element' &&
      child.tagName === 'span' &&
      getClassList(child.properties?.className).includes('line'),
  );

  if (lineElements.length > 0) {
    return lineElements.map((line) => line.children ?? []);
  }

  const raw = getTextContent(code).replace(/\n$/, '');
  if (!raw) return [];
  return raw.split('\n').map((line) => (line ? [textNode(line)] : []));
};

const buildLine = (children: HastNode[]): HastNode => {
  const isEmpty = children.length === 0 || getTextContentArray(children) === '';
  return element('span', { dataSlot: 'code-block-line', dataVariant: 'default' }, [
    element(
      'span',
      { dataSlot: 'code-block-line-content' },
      isEmpty ? [textNode('\n')] : children,
    ),
  ]);
};

const getTextContentArray = (nodes: HastNode[]): string =>
  nodes.map(getTextContent).join('');

const transformCodeBlock = (pre: HastNode): HastNode | null => {
  const code = (pre.children ?? []).find(
    (child) => child.type === 'element' && child.tagName === 'code',
  );
  if (!code) return null;

  const preStyle = typeof pre.properties?.style === 'string' ? pre.properties.style : '';
  const wrap = /white-space\s*:\s*pre-wrap/.test(preStyle);
  const language = pre.properties?.dataLanguage;
  const lines = getLineContents(code);

  const codeElement = element(
    'code',
    { dataSlot: 'code-block-code' },
    lines.map(buildLine),
  );

  const contentProperties: Record<string, any> = {
    dataSlot: 'code-block-content',
    dir: 'ltr',
    tabIndex: 0,
    style: normalizeStyle(preStyle),
  };
  if (wrap) contentProperties.dataWrap = 'true';
  if (language) contentProperties.dataLanguage = language;

  const content = element('pre', contentProperties, [codeElement]);

  const copyButton = element(
    'button',
    {
      type: 'button',
      dataSlot: 'code-block-copy-button',
      ariaLabel: 'Copy',
    },
    [codeIcon('copy'), codeIcon('check')],
  );

  const liveRegion = element('span', {
    ariaLive: 'polite',
    className: ['sr-only'],
  });

  const actions = element('div', { dataSlot: 'code-block-actions' }, [
    copyButton,
    liveRegion,
  ]);

  return element(
    'div',
    {
      dataSlot: 'code-block',
      dataVariant: 'default',
      dataSize: 'default',
    },
    [actions, content],
  );
};

const isShikiCodeBlock = (node: HastNode): boolean => {
  const classList = getClassList(node.properties?.className ?? node.properties?.class);
  return node.type === 'element' && node.tagName === 'pre' && classList.includes('astro-code');
};

const visitAndTransform = (node: HastNode): void => {
  if (!node.children) return;

  for (let index = 0; index < node.children.length; index += 1) {
    const child = node.children[index];

    if (isShikiCodeBlock(child)) {
      const block = transformCodeBlock(child);
      if (block) {
        node.children[index] = block;
        continue;
      }
    }

    visitAndTransform(child);
  }
};

/**
 * Wraps Shiki-highlighted code blocks in shadcn Base UI code block slots.
 */
export function rehypeCodeBlock() {
  return function transformer(tree: HastNode) {
    visitAndTransform(tree);
  };
}

export default rehypeCodeBlock;
