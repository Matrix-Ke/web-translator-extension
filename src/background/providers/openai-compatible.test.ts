import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../shared/settings-schema';
import { openAICompatibleProvider, endpointFor, parseJsonContent, validateResults } from './openai-compatible';

describe('OpenAI-compatible provider helpers', () => {
  it('builds a chat completions endpoint from common base URLs', () => {
    expect(endpointFor('https://api.openai.com/v1')).toBe('https://api.openai.com/v1/chat/completions');
    expect(endpointFor('https://company.example/api')).toBe('https://company.example/api/v1/chat/completions');
    expect(endpointFor('https://company.example/v1/chat/completions')).toBe('https://company.example/v1/chat/completions');
  });

  it('accepts fenced JSON returned by a model', () => {
    expect(parseJsonContent('```json\n{"translations":[]}\n```')).toEqual({ translations: [] });
  });

  it('rejects an incomplete batch', () => {
    expect(() => validateResults({ translations: [{ id: 'a', text: 'A' }] }, new Set(['a', 'b']))).toThrow(/incomplete/i);
  });
});

describe('connection diagnostics', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('times out a stalled request', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')));
    })));
    const check = expect(openAICompatibleProvider.test(DEFAULT_SETTINGS.providers.openai)).rejects.toThrow(/响应头超过 28 秒/);
    await vi.advanceTimersByTimeAsync(28000);
    await check;
  });

  it('rejects successful HTTP responses without model output', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));
    await expect(openAICompatibleProvider.test(DEFAULT_SETTINGS.providers.openai)).rejects.toThrow(/empty/);
  });
});

describe('company streaming', () => {
  const profile = { ...DEFAULT_SETTINGS.providers.company, baseUrl: 'https://example.test/v1' };
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps processing a slow stream across split UTF-8 bytes beyond 25 seconds', async () => {
    vi.useFakeTimers();
    const content = JSON.stringify({ translations: [{ id: 'a', text: '你好' }] });
    const event = JSON.stringify({ choices: [{ delta: { content } }] });
    const bytes = new TextEncoder().encode(`: comment\r\n\r\ndata: ${event}\r\n\r\ndata: [DONE]\n\n`);
    const cut = bytes.indexOf(0xe4) + 1;
    const mock = vi.fn(async (_url, { signal, body }) => {
      expect(JSON.parse(body).stream).toBe(true);
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.slice(0, cut));
          signal.addEventListener('abort', () => controller.error(new Error('aborted')));
          setTimeout(() => controller.enqueue(bytes.slice(cut)), 45000);
        },
      }), { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
    });
    vi.stubGlobal('fetch', mock);
    const pending = openAICompatibleProvider.translate(profile, [{id:'a',text:'Hello'}], 'auto', 'Chinese');
    await vi.advanceTimersByTimeAsync(45000);
    await expect(pending).resolves.toEqual([{ id: 'a', text: '你好' }]);
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('distinguishes a stalled body from missing headers and does not replay it', async () => {
    vi.useFakeTimers();
    const mock = vi.fn(async (_url, { signal }) => new Response(new ReadableStream({
      start(controller) {
        signal.addEventListener('abort', () => controller.error(new Error('aborted')));
      },
    }), { headers: { 'Content-Type': 'text/event-stream' } }));
    vi.stubGlobal('fetch', mock);
    const check = expect(openAICompatibleProvider.test(profile)).rejects.toThrow(/120 秒/);
    await vi.advanceTimersByTimeAsync(120000);
    await check;
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('falls back to JSON when a gateway rejects streaming', async () => {
    const mock = vi.fn()
      .mockResolvedValueOnce(Response.json({error:{message:'stream unsupported'}}, {status:400}))
      .mockResolvedValueOnce(Response.json({choices:[{message:{content:'OK'}}]}));
    vi.stubGlobal('fetch', mock);
    await openAICompatibleProvider.test(profile);
    expect(JSON.parse(mock.mock.calls[1][1].body).stream).toBeUndefined();
  });
});

describe('academic translation modes', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('enables thinking only on explicit DeepSeek refinement and keeps the glossary language-specific', async () => {
    const unit = { id: 'test', text: 'Rigid body [1]' };
    const mock = vi.fn<(url: string, options: { body: string }) => Promise<Response>>(async () => Response.json({
      choices: [{ message: { content: JSON.stringify({ translations: [unit] }) } }],
    }));
    vi.stubGlobal('fetch', mock);
    const { deepseek, openai, company } = DEFAULT_SETTINGS.providers;
    await openAICompatibleProvider.translate(deepseek, [unit], 'auto', 'Chinese (Simplified)');
    await openAICompatibleProvider.translate(deepseek, [unit], 'auto', 'Chinese (Simplified)', {refine:true});
    await openAICompatibleProvider.translate(openai, [unit], 'auto', 'Japanese', {refine:true});
    await openAICompatibleProvider.translate({...company, baseUrl:'https://example.test'}, [unit], 'auto', 'Chinese (Simplified)', {refine:true});
    const [fast, refined, other, gateway] = mock.mock.calls.map(([, options]) => JSON.parse(options.body));
    expect(fast.thinking.type).toBe('disabled');
    expect(fast.messages[0].content).toContain('逆运动学');
    expect(fast.messages[0].content).toContain('LaTeX');
    expect(refined.thinking.type).toBe('enabled');
    expect(refined.messages[0].content).toContain('numerical bounds');
    expect(other.messages[0].content).not.toContain('逆运动学');
    expect(other.thinking).toBeUndefined();
    expect(gateway.thinking).toBeUndefined();
    expect(gateway.messages[0].content).toBe(refined.messages[0].content);
  });
});
