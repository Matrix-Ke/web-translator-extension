// LaTeXML sometimes wraps entire appendix sections in a figure, so never
// exclude every descendant of a figure indiscriminately.
const SKIP = [
  'table', '.ltx_table', '.ltx_tabular', '[role="table"]', '[role="grid"]', '[role="treegrid"]',
  'caption', '.ltx_subcaption',
  '.table-caption', '.subcaption', '.subfig-caption',
  '.figure-title', '.table-title', '.ltx_title_figure', '.ltx_title_table', '.ltx_tag_figure', '.ltx_tag_table',
  '.ltx_algorithm', '.ltx_algorithmic', '.ltx_listing', '.algorithm', '.algorithmic',
  '.algorithm2e', '.pseudocode', '.pseudo-code', '.ps-root',
].join(',');

export const FIGURE_CAPTION = 'figcaption,.figcaption,.figure-caption,[role="caption"],div.ltx_caption,p.ltx_caption';
const FIGURE_LABEL = /^\s*Fig(?:ure)?\.?\s*[A-Z]?\d+(?:[.-]\d+)*\s*[:：]\s*/i;
const SUBFIGURE = /^\s*[(（][a-zA-Z0-9]{1,3}[)）]/;

function descriptiveCaption(text: string): boolean {
  const body = text.replace(FIGURE_LABEL, '').trim();
  if (SUBFIGURE.test(body) || /^(?:Table|Algorithm)\s*[A-Z]?\d+/i.test(body)) return false;
  // Recover explanatory prose without reintroducing short plot labels.
  const words = body.match(/\p{L}+/gu)?.length ?? 0;
  return words >= 12 || (words >= 5 && /\b(?:is|are|was|were|we|shows?|compares?|illustrates?|converges?)\b/i.test(body))
    || (body.length >= 24 && /[。！？]/.test(body));
}

export function excludedBlock(element: Element): boolean {
  if (element.matches(SKIP)) return true;
  if (element.matches(FIGURE_CAPTION)) {
    return !descriptiveCaption(element.textContent ?? '');
  }
  if (element.matches('.ltx_caption')) return true;
  if (!element.matches('p,div,h1,h2,h3,h4,h5,h6')) return false;
  const container = element.closest('figure,[role="figure"],.ltx_figure,section,article');
  if (!container?.matches('figure,[role="figure"],.ltx_figure')) return false;
  return element.matches('h1,h2,h3,h4,h5,h6') || /^\s*[(（][a-zA-Z0-9]{1,3}[)）]/.test(element.textContent ?? '');
}

export function insideExcludedBlock(element: Element): boolean {
  return Boolean(element.closest(SKIP)) || excludedBlock(element);
}

// Broken algorithm2e markup on arXiv is often a series of ordinary paragraphs.
// The environment opener can follow genuine prose in the very same paragraph.
const OPENER = /(?:\\begin\s*)?\{(?:algorithm\*?|algorithmic|algorithm2e)\}/i;
const COMMAND = /\\(?:DontPrintSemicolon|SetKw\w*|SetCommentSty|Kw(?:In|Out|Data|Result|Param|Init|Prob|To|Ret)\w*|t(?:cp|cc)(?:\*|\b)|(?:u|l|e|le)?(?:If|Else|ElseIf)\b|For(?:Each|All)?\b|While\b|State\b|Require\b|Ensure\b|EndFor\b|EndIf\b)/;
const ASSIGNMENT = /(?:^|\n)\s*[a-zA-Z_]\w*(?:\[[^\]\n]+\])?\s*=(?!=)\s*[a-zA-Z_]\w*\[[^\]\n]+\]/;

export function proseOnly(text: string, element: HTMLElement): string {
  const prefix = text.split(OPENER, 1)[0];
  if (COMMAND.test(prefix) || (element.matches('.ltx_p') && ASSIGNMENT.test(prefix))) return '';
  if (FIGURE_LABEL.test(prefix)) return descriptiveCaption(prefix) ? prefix.replace(FIGURE_LABEL, '') : '';
  if (/^\s*(?:Table|Algorithm)\s*[A-Z]?\d+(?:[.-]\d+)*\s*[:：]/i.test(prefix)) return '';
  return prefix;
}
