import { intact, setTranslation, type Formulas } from './formulas';
import type { TranslationResponse, TranslationUnit } from '../shared/translation-types';
import type { ExtractedDocument } from './dom-extractor';

interface Fragment {
  unit: TranslationUnit;
  output?: HTMLElement;
  original?: string;
}

let settingsVersion = 0;

export function invalidateRefinements(): void {
  settingsVersion++;
}

// Group by original DOM block, even when different batches arrive out of order.
export function paragraphControls(job: ExtractedDocument) {
  const version = settingsVersion;
  const blocks = new Map<HTMLElement, Fragment[]>();
  const byId = new Map<string, Fragment>();
  for (const unit of job.units) {
    const source = job.elements.get(unit.id)!;
    const fragments = blocks.get(source) ?? [];
    const fragment = { unit };
    fragments.push(fragment);
    blocks.set(source, fragments);
    byId.set(unit.id, fragment);
  }
  return (id: string, output: HTMLElement) => {
    const source = job.elements.get(id)!;
    const fragments = blocks.get(source);
    if (!fragments) return;
    const fragment = byId.get(id)!;
    fragment.output = output;
    fragment.original = output.textContent ?? '';
    setTranslation(output, fragment.original, job.formulas);
    if (!fragments.every(f => f.output)) return;
    blocks.delete(source);
    addControl(fragments, version, job.formulas);
  };
}

function addControl(fragments: Fragment[], version: number, formulas: Formulas): void {
  const units = fragments.map(f => f.unit);
  const outputs = fragments.map(f => f.output!);
  const original = fragments.map(f => f.original!);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'wt-refine';
  button.textContent = '精翻';
  button.title = '仅重新翻译本段，可能产生 API 费用。DeepSeek 将开启思考模式。';
  const status = document.createElement('span');
  status.className = 'wt-refine-status';
  status.setAttribute('role', 'status');
  outputs[outputs.length - 1].after(button, status);

  let refined: string[] | undefined;
  let showingRefined = false;
  function display(texts: string[], refinedView: boolean): void {
    outputs.forEach((node, index) => setTranslation(node, texts[index], formulas));
    showingRefined = refinedView;
    status.textContent = refinedView ? '精翻版' : '初译版';
    button.textContent = refinedView ? '查看初译' : '查看精翻';
    button.title = '切换本段译文，不会再次请求 API';
  }

  button.onclick = async event => {
    event.preventDefault();
    event.stopPropagation();
    // Only a reader's own click may start an additional billed request.
    if (!event.isTrusted || button.disabled || !button.isConnected) return;
    if (refined) {
      display(showingRefined ? original : refined, !showingRefined);
      return;
    }
    if (version !== settingsVersion) {
      status.textContent = '设置已更改，请先重新翻译网页。';
      return;
    }
    button.disabled = true;
    button.textContent = '精翻中…';
    status.textContent = '';
    try {
      const requestId = crypto.getRandomValues(new Uint32Array(4)).join('-');
      const response: TranslationResponse = await chrome.runtime.sendMessage({
        type: 'TRANSLATE_UNITS', requestId, units, refine: true,
      });
      if (!button.isConnected || outputs.some(node => !node.isConnected)) return;
      if (version !== settingsVersion) throw new Error('设置已更改，请先重新翻译网页。');
      if (response?.error) throw new Error(response.error);
      if (response?.results?.length !== units.length ||
          units.some((unit, i) => response.results[i].id !== unit.id || !response.results[i].text.trim() || !intact(unit.text, response.results[i].text))) {
        throw new Error('返回的译文不完整。');
      }
      refined = response.results.map(result => result.text);
      display(refined, true);
    } catch (error) {
      button.textContent = '重试精翻';
      status.textContent = error instanceof Error ? error.message : '精翻失败，已保留初译。';
    } finally {
      button.disabled = false;
    }
  };
}
