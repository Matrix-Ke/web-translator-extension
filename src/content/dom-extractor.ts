import { FIGURE_CAPTION, insideExcludedBlock, proseOnly } from './paper-exclusions';
import { insideMath, protectedText, TOKEN, type Formulas } from './formulas';
import { PAGE_UI } from './ui-exclusions';
import { FIRST_BATCH_CHARACTERS, MAX_BATCH_CHARACTERS as MAX_UNIT_LENGTH } from './batches';
import type { TranslationUnit } from '../shared/translation-types';

const BLOCK_SELECTOR = 'p,li,blockquote,' + FIGURE_CAPTION;
const SKIP_SELECTOR = 'script,style,noscript,template,pre,code,' + PAGE_UI;
const PATENT_BLOCK = 'div:is(.abstract,.description-paragraph,.claim-text)';
const PATENT_SECTION = 'article.result[itemtype$="/ScholarlyArticle"] section:is([itemprop="abstract"],[itemprop="description"],[itemprop="claims"])';

function hasReadingText(text: string): boolean {
  const cjk = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu);
  if ((cjk?.length ?? 0) >= 24) return true;
  const words = text.match(/\p{L}[\p{L}\p{M}]*(?:[-’'][\p{L}\p{M}]+)*/gu);
  return (words?.length ?? 0) >= 12;
}

export interface ExtractedDocument {
  units: TranslationUnit[];
  formulas: Formulas;
  elements: Map<string, HTMLElement>;
}

function splitText(text: string, firstLimit: number): string[] {
  let limit = firstLimit;
  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > limit) {
    const boundary = remaining.lastIndexOf(' ', limit);
    let splitAt = boundary > limit * 0.55 ? boundary : limit;
    const marker = remaining.lastIndexOf('⟦M', splitAt - 1);
    if (marker > 0 && remaining.indexOf('⟧', marker) >= splitAt) splitAt = marker;
    limit = MAX_UNIT_LENGTH;
    chunks.push(remaining.slice(0, splitAt).trim());
    remaining = remaining.slice(splitAt).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

function isSourceBlock(element: HTMLElement, blockSelector = BLOCK_SELECTOR): boolean {
  if (!element.textContent?.trim() || element.closest(SKIP_SELECTOR) || insideMath(element) || insideExcludedBlock(element)) return false;
  return !element.parentElement?.closest(blockSelector);
}

function patentBlocks(root: ParentNode) {
  // Google Patents replaces the initial article with patent-text components.
  // Keep an entire numbered claim together, including its nested claim-text clauses.
  const rendered = root.querySelectorAll<HTMLElement>(`patent-text ${PATENT_BLOCK}`);
  const blocks = rendered.length ? rendered : root.querySelectorAll<HTMLElement>(`${PATENT_SECTION} ${PATENT_BLOCK}`);
  return Array.from(blocks).filter(element => isSourceBlock(element, PATENT_BLOCK));
}

function sourceBlocks(root: ParentNode) {
  const patents = patentBlocks(root);
  if (patents.length) return patents;
  // Prefer the LaTeXML article when the page wraps it in a separate interface.
  const paper = root.querySelector<HTMLElement>('article.ltx_document');
  const candidates = Array.from((paper ?? root).querySelectorAll<HTMLElement>(BLOCK_SELECTOR))
    .filter(element => isSourceBlock(element));
  if (candidates.length) return candidates;
  const fallback = Array.from(root.querySelectorAll<HTMLElement>('main,article,[role="main"]'))
    .filter(element => isSourceBlock(element));
  return fallback.length ? fallback : Array.from(root.querySelectorAll<HTMLElement>('body > div'))
    .filter(element => isSourceBlock(element));
}

function hasRoomBelow(element: HTMLElement): boolean {
  // A grid or horizontal flex container would lay out a translation as another cell.
  let parent = element.matches('li') ? element : element.parentElement;
  while (parent) {
    const { display, flexDirection } = getComputedStyle(parent);
    if (display !== 'contents') return !/grid|table/.test(display) &&
      (!display.includes('flex') || flexDirection.startsWith('column'));
    parent = parent.parentElement;
  }
  return true;
}

// LaTeXML can put a whole list of topics in one paragraph, separated by
// explicit line breaks. Keep inline formatting, math and links with each topic.
function readingBlocks(element: HTMLElement): HTMLElement[] {
  if (!element.matches('p') || !element.querySelector(':scope > br')) return [element];
  const raw = element.textContent ?? '';
  if (proseOnly(raw, element) !== raw) return [element];

  const groups: ChildNode[][] = [[]];
  for (const node of element.childNodes) {
    if (node instanceof HTMLBRElement) groups.push([]);
    else groups[groups.length - 1].push(node);
  }
  const lines = groups.filter(nodes => nodes.some(node => node.textContent?.trim()));
  if (lines.length < 2) return [element];

  return lines.map(nodes => {
    const line = document.createElement('span');
    line.dataset.wtLine = '';
    nodes[0].before(line);
    line.append(...nodes);
    return line;
  });
}

export function extractDocument(root: ParentNode = document): ExtractedDocument {
  const units: TranslationUnit[] = [];
  const formulas: Formulas = new Map();
  const elements = new Map<string, HTMLElement>();
  sourceBlocks(root).filter(hasRoomBelow).flatMap(readingBlocks).forEach((element, elementIndex) => {
    const text = protectedText(element, formulas);
    if (!hasReadingText(text.replace(TOKEN, ' '))) return;
    splitText(text, units.length ? MAX_UNIT_LENGTH : FIRST_BATCH_CHARACTERS).forEach((chunk, chunkIndex) => {
      const id = `unit-${elementIndex}-${chunkIndex}`;
      units.push({ id, text: chunk });
      elements.set(id, element);
    });
  });
  return { units, elements, formulas };
}

export { MAX_UNIT_LENGTH };
