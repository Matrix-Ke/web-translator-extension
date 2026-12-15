import { FIGURE_CAPTION, insideExcludedBlock, proseOnly } from './paper-exclusions';
import { insideMath, protectedText, type Formulas } from './formulas';
import { FIRST_BATCH_CHARACTERS, MAX_BATCH_CHARACTERS as MAX_UNIT_LENGTH } from './batches';
import type { TranslationUnit } from '../shared/translation-types';

const BLOCK_SELECTOR = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,dt,dd,' + FIGURE_CAPTION;
const SKIP_SELECTOR = 'script,style,noscript,template,pre,code,textarea,input,select,button,[contenteditable="true"],[data-web-translator-ignore]';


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

function isTranslatable(element: HTMLElement): boolean {
  if (!element.textContent?.trim() || element.closest(SKIP_SELECTOR) || insideMath(element) || insideExcludedBlock(element)) return false;
  const parentBlock = element.parentElement?.closest(BLOCK_SELECTOR);
  return !parentBlock || parentBlock === element;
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
  // LaTeXML repeats the table of contents both before and inside the paper.
  const paper = root.querySelector<HTMLElement>('article.ltx_document');
  const candidates = Array.from((paper ?? root).querySelectorAll<HTMLElement>(BLOCK_SELECTOR))
    .filter((element) => isTranslatable(element) && !(paper && element.closest('nav')));
  const fallback = candidates.length ? candidates : Array.from(root.querySelectorAll<HTMLElement>('main,article,[role="main"]')).filter(isTranslatable);
  const sourceElements = fallback.length ? fallback : Array.from(root.querySelectorAll<HTMLElement>('body > div')).filter(isTranslatable);

  sourceElements.flatMap(readingBlocks).forEach((element, elementIndex) => {
    const text = protectedText(element, formulas);
    if (text.length < 2) return;
    splitText(text, units.length ? MAX_UNIT_LENGTH : FIRST_BATCH_CHARACTERS).forEach((chunk, chunkIndex) => {
      const id = `unit-${elementIndex}-${chunkIndex}`;
      units.push({ id, text: chunk });
      elements.set(id, element);
    });
  });
  return { units, elements, formulas };
}

export { MAX_UNIT_LENGTH };
