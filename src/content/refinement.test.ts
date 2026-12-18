import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderTranslations, restoreTranslations } from './bilingual-renderer';
import { extractDocument } from './dom-extractor';
import { invalidateRefinements, paragraphControls } from './refinement';

function setup() {
  document.body.innerHTML = '<p>' + 'word '.repeat(240) + '</p><p>The next paragraph explains how to repeat the measurements with a different robot and initial state.</p>';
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

describe('line-separated reading blocks', () => {
  it('interleaves translations and scopes refinement to one topic, preserving original nodes on restore', async () => {
    document.body.innerHTML = '<p>This section explains how to choose the initial conditions for the simulation.<br class="ltx_break">' +
      '<span class="ltx_font_bold">Reactive planning</span> works well when the goal changes during execution as shown in <a href="#ref">[69]</a>.<br>' +
      '<strong>Constraints</strong> must preserve <math><mi>x</mi></math> throughout the experiment so the reported measurements can be compared across runs.</p>';
    const before = document.body.innerHTML;
    const link = document.querySelector('a');
    const job = extractDocument();
    expect(job.units.map(unit => unit.text)).toEqual([
      'This section explains how to choose the initial conditions for the simulation.', 'Reactive planning works well when the goal changes during execution as shown in [69].', 'Constraints must preserve ⟦M0⟧ throughout the experiment so the reported measurements can be compared across runs.',
    ]);
    const render = paragraphControls(job);
    const results = job.units.map(({id,text}) => ({id,text:'译 ' + text}));
    renderTranslations(results.reverse(), job.elements, render);
    const lines = document.querySelectorAll('p > [data-wt-line]');
    expect(lines).toHaveLength(3);
    for (const [index, line] of lines.entries()) {
      const translation = line.nextElementSibling!;
      expect(translation.classList.contains('web-translator-translation')).toBe(true);
      expect(translation.getAttribute('data-translation-id')).toBe(job.units[index].id);
      expect(translation.querySelectorAll('button')).toHaveLength(1);
    }
    const send = vi.fn().mockResolvedValue({ results: [{id:job.units[1].id, text:'精翻第二段'}] });
    vi.stubGlobal('chrome', {runtime:{sendMessage:send}});
    const button = lines[1].nextElementSibling!.querySelector('button')!;
    await button.onclick!.call(button, {isTrusted:true,preventDefault(){},stopPropagation(){}} as PointerEvent);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({units:[job.units[1]],refine:true}));
    expect(lines[1].nextElementSibling!.textContent).toContain('精翻第二段');
    expect(lines[2].nextElementSibling!.querySelector('math')).not.toBeNull();
    restoreTranslations();
    expect(document.body.innerHTML).toBe(before);
    expect(document.querySelector('a')).toBe(link);
  });
});
