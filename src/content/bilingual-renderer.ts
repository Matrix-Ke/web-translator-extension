import type { TranslationResult } from '../shared/translation-types';

const TRANSLATION_CLASS = 'web-translator-translation';
const STYLE_ID = 'web-translator-style';

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .${TRANSLATION_CLASS} { display: block; margin: .35em 0 1em; padding: .55em .85em; background-color: rgba(66, 170, 134, .085); border-radius: 0 6px 6px 0; border-inline-start: 2px solid #68b59f; color: inherit; font: 0.94em/1.65 system-ui, sans-serif; white-space: pre-wrap; }
    [data-wt-line] ~ .${TRANSLATION_CLASS} + br { display: none; }
    .${TRANSLATION_CLASS}[data-wt-inline="true"] { display: inline; margin: 0 .25em; padding: .1em .35em; }
    .${TRANSLATION_CLASS} .wt-refine {
      all: unset; display: inline-block; vertical-align: middle; margin-inline-start: .7em;
      padding: 1px 8px; border: 1px solid #a2c6b5; border-radius: 6px; background: #f3faf7;
      color: #1d634f; font: 500 12px/1.65 system-ui, sans-serif; cursor: pointer; white-space: nowrap;
    }
    .${TRANSLATION_CLASS} .wt-refine:is(:hover,:focus-visible) { background: #1d634f; color: #fff; }
    .${TRANSLATION_CLASS} .wt-refine:disabled { opacity: .7; cursor: progress; }
    .${TRANSLATION_CLASS} .wt-refine-status:not(:empty) { margin-inline-start: .5em; font: 12px/1.5 system-ui, sans-serif; }
  `;
  document.head.append(style);
}

export function renderTranslations(results: TranslationResult[], elements: Map<string, HTMLElement>, onRender?: (id: string, output: HTMLElement) => void): void {
  ensureStyles();
  for (const result of results) {
    const element = elements.get(result.id);
    if (!element || !result.text) continue;
    const translation = document.createElement(element.hasAttribute('data-wt-line') ? 'span' : 'div');
    translation.className = TRANSLATION_CLASS;
    translation.dataset.translationId = result.id;
    translation.setAttribute('data-web-translator-ignore', '');
    const output = document.createElement('span');
    output.textContent = result.text;
    translation.append(output);
    if (element.matches('dt,dd')) translation.dataset.wtInline = 'true';
    element.dataset.wtOwner ||= `owner-${Math.random().toString(36).slice(2)}`;
    translation.dataset.translationOwner = element.dataset.wtOwner;
    // Batches can complete out of order when a paragraph spans multiple requests.
    const chunk = Number(result.id.split('-').at(-1));
    let anchor = element;
    while (anchor.nextElementSibling instanceof HTMLElement &&
           anchor.nextElementSibling.dataset.translationOwner === element.dataset.wtOwner) {
      const previousChunk = Number(anchor.nextElementSibling.dataset.translationId?.split('-').at(-1));
      if (previousChunk > chunk) break;
      anchor = anchor.nextElementSibling;
    }
    anchor.insertAdjacentElement('afterend', translation);
    onRender?.(result.id, output);
  }
}

export function restoreTranslations(): void {
  document.querySelectorAll<HTMLElement>(`.${TRANSLATION_CLASS}`).forEach((element) => element.remove());
  document.querySelectorAll<HTMLElement>('span[data-wt-line]').forEach(line => line.replaceWith(...line.childNodes));
  document.querySelectorAll<HTMLElement>('[data-wt-owner]').forEach((element) => delete element.dataset.wtOwner);
}
