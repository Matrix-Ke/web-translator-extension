import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderTranslations, restoreTranslations } from './bilingual-renderer';
import { extractDocument } from './dom-extractor';
import { invalidateRefinements, paragraphControls } from './refinement';

function setup() {
  document.body.innerHTML = '<p>' + 'x'.repeat(1200) + '</p><p>Other paragraph</p>';
  const job = extractDocument();
  const onRender = paragraphControls(job);
  const render = (i: number) => renderTranslations([{ id: job.units[i].id, text: '初' + i }], job.elements, onRender);
  const send = vi.fn();
  vi.stubGlobal('chrome', { runtime: { sendMessage: send } });
  render(1);
  expect(document.querySelector('button')).toBeNull();
  render(0);
  expect(document.querySelectorAll('button')).toHaveLength(1);
  render(2);
  const button = document.querySelector('button')!;
  const click = () => button.onclick!.call(button, {
    isTrusted: true, preventDefault() {}, stopPropagation() {},
  } as PointerEvent);
  const texts = () => Array.from(document.querySelectorAll('.web-translator-translation'), e => e.firstChild?.textContent);
  const results = job.units.slice(0, 2).map(({ id }, i) => ({ id, text: '精' + i }));
  return { send, button, click, texts, results, job };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('paragraph refinement', () => {
  it('uses just this paragraph, blocks duplicate clicks, and toggles locally', async () => {
    const { send, button, click, texts, results, job } = setup();
    button.click();
    expect(send).not.toHaveBeenCalled();
    send.mockResolvedValue({ results });
    const pending = click();
    expect(button.disabled).toBe(true);
    expect(texts()).toEqual(['初0', '初1', '初2']);
    click();
    await pending;
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      type: 'TRANSLATE_UNITS', refine: true, units: job.units.slice(0, 2),
    }));
    expect(texts()).toEqual(['精0', '精1', '初2']);
    await click();
    expect(texts()).toEqual(['初0', '初1', '初2']);
    await click();
    expect(texts()).toEqual(['精0', '精1', '初2']);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('keeps every original fragment on a partial response and allows retry', async () => {
    const { send, click, texts, button, results } = setup();
    send.mockResolvedValueOnce({ results: results.slice(1) }).mockResolvedValueOnce({ results });
    await click();
    expect(texts()).toEqual(['初0', '初1', '初2']);
    expect(button.textContent).toBe('重试精翻');
    await click();
    expect(texts()).toEqual(['精0', '精1', '初2']);
  });

  it('does not send an old paragraph after switching providers', async () => {
    const { send, click } = setup();
    invalidateRefinements();
    await click();
    expect(send).not.toHaveBeenCalled();
  });

  it('discards results after restoring the original page', async () => {
    const { send, click, results, texts } = setup();
    send.mockResolvedValue({ results });
    const pending = click();
    restoreTranslations();
    await pending;
    expect(texts()).toEqual([]);
    expect(document.querySelector('button')).toBeNull();
  });
});
