import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderTranslations, restoreTranslations } from './bilingual-renderer';

describe('bilingual renderer', () => {
  it('adds and removes translation layers without changing original text', () => {
    document.body.innerHTML = '<p id="source">Hello</p>';
    const source = document.querySelector('p') as HTMLElement;
    renderTranslations([{ id: 'a', text: '你好' }], new Map([['a', source]]));
    expect(document.body.textContent).toContain('Hello');
    expect(document.body.textContent).toContain('你好');
    restoreTranslations();
    expect(document.body.textContent).toBe('Hello');
  });

  it('keeps translations inside the original list item', () => {
    document.body.innerHTML = '<ul><li id="source">Original text</li><li>Next item</li></ul>';
    const source = document.querySelector<HTMLElement>('#source')!;
    const elements = new Map([['unit-0-0', source], ['unit-0-1', source]]);
    renderTranslations([{ id: 'unit-0-1', text: '乙' }, { id: 'unit-0-0', text: '甲' }], elements);
    expect(document.querySelector('ul')?.children).toHaveLength(2);
    expect(source.textContent).toBe('Original text甲乙');
    restoreTranslations();
    expect(source.textContent).toBe('Original text');
  });
});

describe('page translation progress', () => {
  const prose = 'The arm can move to a new goal if the path remains clear.';
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
    document.body.replaceChildren();
  });

  async function setup() {
    document.body.innerHTML = ('<p>' + prose + '</p>').repeat(9);
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 200, 30));
    const sendMessage = vi.fn();
    const addListener = vi.fn();
    vi.stubGlobal('chrome', {
      runtime: { sendMessage, onMessage: { addListener } },
      storage: { onChanged: { addListener: vi.fn() } },
    });
    await import('./content-script');
    const request = (type: string, concurrency = 1) => {
      const reply = vi.fn();
      addListener.mock.calls[0][0]({ type, concurrency }, {}, reply);
      expect(reply).toHaveBeenCalledWith({ ok: true });
    };
    const status = () => {
      const reply = vi.fn();
      addListener.mock.calls[0][0]({type:'READING_STATUS'}, {}, reply);
      return reply.mock.calls[0][0];
    };
    return { request, sendMessage, status, rect };
  }

  it('renders the first batch before the second completes and retains it on failure', async () => {
    const { request, sendMessage, status } = await setup();
    let fail!: () => void;
    sendMessage.mockImplementationOnce(({ units }) => ({
      results: units.map(({ id }: {id: string}) => ({ id, text: '你好' })),
    })).mockImplementationOnce(() => new Promise(resolve => {
      fail = () => resolve({ error: 'HTTP 401' });
    }));
    request('PING');
    request('TRANSLATE_PAGE');
    request('TRANSLATE_PAGE');
    expect(sendMessage).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(document.querySelectorAll('.web-translator-translation')).toHaveLength(8);
    expect(status()).toMatchObject({state: 'running', done:8, total:9});
    fail();
    await Promise.resolve();
    expect(status()).toMatchObject({state:'error',error:'HTTP 401'});
    expect(document.body.textContent).not.toContain('HTTP 401');
    expect(document.querySelectorAll('.web-translator-translation')).toHaveLength(8);
    request('RESTORE_PAGE');
    expect(status().state).toBe('idle');
    expect(document.body.textContent).toBe(prose.repeat(9));
  });

  it('ignores a late result after restore and skips the remaining batches', async () => {
    const { request, sendMessage, status } = await setup();
    sendMessage.mockResolvedValue({ results: [{ id: 'unit-0-0', text: '迟到' }] });
    request('TRANSLATE_PAGE');
    request('RESTORE_PAGE');
    await Promise.resolve();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(status().state).toBe('idle');
    expect(document.body.textContent).toBe(prose.repeat(9));
  });

  it('starts two batches and keeps a split paragraph in order when the second finishes first', async () => {
    const { request, sendMessage, status } = await setup();
    document.body.innerHTML = '<p>' + 'test '.repeat(240) + '</p>';
    let finish!: () => void;
    sendMessage.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ results: [{ id: 'unit-0-0', text: '甲' }] });
    })).mockResolvedValueOnce({ results: [{ id: 'unit-0-1', text: '乙' }] });
    request('TRANSLATE_PAGE', 2);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    await Promise.resolve();
    expect(document.body.textContent).toContain('乙');
    finish();
    await vi.waitFor(() => expect(status().state).toBe('complete'));
    expect(document.body.textContent).toContain('甲乙');
    request('RESTORE_PAGE');
  });

  it('limits prefetch to two screens, skips jumps, and remembers translated paragraphs', async () => {
    const { request, sendMessage, status, rect } = await setup();
    vi.useFakeTimers();
    let offset = 0;
    const paragraphs = Array.from(document.querySelectorAll('p'));
    rect.mockImplementation(function(this: HTMLElement) {
      return new DOMRect(0, (paragraphs.indexOf(this as HTMLParagraphElement) - offset) * innerHeight, 200, 30);
    });
    const visited: string[] = [];
    sendMessage.mockImplementation(({units}) => ({
      results: units.map(({id}: {id: string}) => {
        visited.push(id);
        return {id, text:'译文'};
      }),
    }));
    async function scroll(position: number) {
      offset = position;
      window.dispatchEvent(new Event('scroll'));
      await vi.advanceTimersByTimeAsync(200);
    }
    request('TRANSLATE_PAGE');
    await vi.advanceTimersByTimeAsync(5000);
    expect(visited).toEqual(['unit-0-0','unit-1-0','unit-2-0']);
    expect(status()).toMatchObject({state:'waiting', done:3, total:3});
    expect(document.querySelector('aside')).toBeNull();
    await scroll(6);
    expect(visited.slice(3)).toEqual(['unit-6-0','unit-7-0','unit-8-0']);
    await scroll(0);
    expect(visited).toHaveLength(6);
    request('PAUSE_PAGE');
    await scroll(3);
    expect(visited).toHaveLength(6);
    request('TRANSLATE_PAGE');
    await vi.advanceTimersByTimeAsync(200);
    expect(status().state).toBe('complete');
    request('RESTORE_PAGE');
    await scroll(0);
    expect(visited).toHaveLength(9);
  });

  it('does not dispatch a multi-screen article stored in one element all at once', async () => {
    const { request, sendMessage, status, rect } = await setup();
    document.body.innerHTML = '<p>' + 'word '.repeat(5000) + '</p>';
    rect.mockReturnValue(new DOMRect(0, 0, 500, innerHeight * 20));
    sendMessage.mockImplementation(({units}) => ({ results: units }));
    request('TRANSLATE_PAGE');
    await vi.waitFor(() => expect(status().state).toBe('waiting'));
    expect(status().translated).toBeLessThan(6);
    expect(status().translated).toBeGreaterThan(0);
    request('RESTORE_PAGE');
  });

  it('keeps split text in order across batches', () => {
    document.body.innerHTML = '<p>Original</p>';
    const source = document.querySelector('p')!;
    const elements = new Map([['a', source], ['b', source]]);
    renderTranslations([{ id: 'a', text: '甲' }], elements);
    renderTranslations([{ id: 'b', text: '乙' }], elements);
    expect(document.body.textContent).toBe('Original甲乙');
  });
});
