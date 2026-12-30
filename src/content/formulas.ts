import { excludedBlock, proseOnly } from './paper-exclusions';
import { PAGE_UI } from './ui-exclusions';

const DISPLAY = '.ltx_equation,.ltx_equationgroup,.ltx_eqn_table,.ltx_tag_equation,.katex-display,.MathJax_Display,math[display="block"],mjx-container[display="true"],.math.display,.equation,.math-block';
const MATH = DISPLAY + ',math,mjx-container,.katex,.MathJax,.MathJax_SVG,.MathJax_CHTML,.ltx_Math,.ltx_math_unparsed,.ltx_markedasmath,.math,.math-inline,.tex-math,.mwe-math-element,[role="math"],img.latex,img.math,script[type^="math/tex"]';
const OMIT = 'style,script,noscript,template,.MathJax_Preview,mjx-assistive-mml,' + PAGE_UI;
const TEX = /\\begin\{(equation\*?|align\*?|gather\*?|multline\*?|displaymath|math)\}[\s\S]*?\\end\{\1\}|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$\$[\s\S]*?\$\$|(?<![\\$])\$(?![\s$])(?:\\.|[^$\n\\])+?(?<!\s)\$(?!\$)/g;
export const TOKEN = /⟦M\d+⟧/g;
export type Formulas = Map<string, Element | string>;

export function insideMath(element: Element): boolean {
  return Boolean(element.closest(MATH));
}

// The actual formula never leaves the tab. Keep a reference to the typeset
// element or store the TeX literal, separate from the serializable units.
export function protectedText(block: HTMLElement, formulas: Formulas): string {
  function mark(value: Element | string) {
    const token = '⟦M' + formulas.size + '⟧';
    formulas.set(token, value);
    return token;
  }
  function visit(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    if (!(node instanceof Element)) return '';
    if (excludedBlock(node)) return ' ';
    if (node.matches(DISPLAY)) return ' ';
    if (node.matches('script[type^="math/tex"]')) {
      return node.previousElementSibling?.matches(MATH) ? '' : mark(node.textContent ?? '');
    }
    if (node.matches(MATH) || node.matches('code')) return mark(node);
    if (node.matches(OMIT)) return ' ';
    if (node.matches('br')) return ' ';
    const text = Array.from(node.childNodes, visit).join('');
    return node !== block && node.matches('div.claim-text') ? ` ${text} ` : text;
  }
  const text = proseOnly(visit(block), block).replace(TEX, raw => mark(raw)).replace(/\s+/g, ' ').trim();
  const prose = text.replace(TOKEN, '').trim();
  if (!/\p{L}/u.test(prose)) return '';
  if (/^[\s()\d.,+\-*/=^_{}\\πΣ∑∫≤≥<>±\p{L}]+$/u.test(prose) &&
      /[=∫∑≤≥]/.test(prose) && !/\p{L}{3}/u.test(prose)) return '';
  return text;
}

export function intact(source: string, translated: string): boolean {
  const expected = source.match(TOKEN) ?? [];
  const actual: string[] = translated.match(TOKEN) ?? [];
  return expected.length === actual.length && expected.every(key => actual.includes(key));
}

// Never parse model output as HTML. Only reproduce locally held math nodes.
function copyMath(source: Element): Node {
  if (source.matches('img')) return document.createTextNode(source.getAttribute('alt') || '〔公式〕');
  const clone = source.cloneNode(true) as Element;
  clone.querySelectorAll('script,style,iframe,object,embed,link,form,input,button,foreignObject,annotation-xml').forEach(n => n.remove());
  for (const el of [clone, ...clone.querySelectorAll('*')]) {
    for (const attr of [...el.attributes]) {
      if (/^(on|id$|src|autofocus|tabindex)/i.test(attr.name) ||
          (/href$/i.test(attr.name) && !attr.value.startsWith('#'))) el.removeAttribute(attr.name);
    }
  }
  return clone;
}

export function setTranslation(el: HTMLElement, text: string, formulas: Formulas): void {
  const content = document.createDocumentFragment();
  let start = 0;
  for (const match of text.matchAll(TOKEN)) {
    const formula = formulas.get(match[0]);
    content.append(text.slice(start, match.index));
    if (formula) content.append(typeof formula === 'string' ? formula : copyMath(formula));
    start = match.index! + match[0].length;
  }
  content.append(text.slice(start));
  el.replaceChildren(content);
}
