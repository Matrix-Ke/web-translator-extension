import type { ProviderProfile, TranslationResult } from '../../shared/translation-types';
import { readChatStream } from './chat-stream';
import { normalizeApiOrigin } from '../../shared/url';
import { translationPrompt } from './translation-prompt';
import { ProviderError, type TranslationOptions, type TranslationProvider } from './provider';

interface ChatResponse {
  choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
  error?: { message?: string };
}

function endpointFor(baseUrl: string): string {
  const normalized = normalizeApiOrigin(baseUrl);
  if (normalized === 'https://api.deepseek.com') return normalized + '/chat/completions';
  if (normalized.endsWith('/chat/completions')) return normalized;
  return normalized.endsWith('/v1') ? `${normalized}/chat/completions` : `${normalized}/v1/chat/completions`;
}

function parseJsonContent(content: string): unknown {
  const trimmed = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        throw new ProviderError('The model returned malformed JSON.');
      }
    }
    throw new ProviderError('The model returned an invalid JSON response.');
  }
}

function contentFromResponse(body: ChatResponse): string {
  const content = body.choices?.[0]?.message?.content;
  if (Array.isArray(content)) return content.map((part) => part.text ?? '').join('');
  if (typeof content === 'string') return content;
  throw new ProviderError('The provider returned an empty response.');
}

function validateResults(value: unknown, expectedIds: Set<string>): TranslationResult[] {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { translations?: unknown }).translations)) {
    throw new ProviderError('The model response did not contain a translations array.');
  }
  const results = (value as { translations: unknown[] }).translations.map((item) => {
    if (!item || typeof item !== 'object') throw new ProviderError('A translation result was malformed.');
    const result = item as { id?: unknown; text?: unknown };
    if (typeof result.id !== 'string' || typeof result.text !== 'string' || !result.text.trim() || !expectedIds.has(result.id)) {
      throw new ProviderError('A translation result contained an unknown or invalid ID.');
    }
    return { id: result.id, text: result.text.trim() };
  });
  if (new Set(results.map((result) => result.id)).size !== expectedIds.size) {
    throw new ProviderError('The provider returned an incomplete translation batch.');
  }
  const byId = new Map(results.map((result) => [result.id, result]));
  return Array.from(expectedIds, (id) => byId.get(id)!);
}

async function request(provider: ProviderProfile, messages: Array<{ role: 'system' | 'user'; content: string }>, options: TranslationOptions = {}, stream = provider.id !== 'openai'): Promise<ChatResponse> {
  const controller = new AbortController();
  // MV3 can terminate a worker when fetch waits 30s for the initial response.
  let timer = setTimeout(() => controller.abort(), 28_000);
  let receivedHeaders = false;
  let response: Response;
  let body: ChatResponse;
  try {
    response = await fetch(endpointFor(provider.baseUrl), {
      method: 'POST',
      signal: options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${provider.apiKey}`,
        ...provider.customHeaders,
      },
      body: JSON.stringify({ model: provider.model, messages, ...(stream && { stream: true }),
        ...(provider.id === 'deepseek' ? { thinking: { type: options.refine ? 'enabled' : 'disabled' } } : { temperature: 0 }) }),
    });
    receivedHeaders = true;
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), 120_000);
    if (response.ok && response.headers.get('content-type')?.includes('text/event-stream')) {
      if (!response.body) throw new ProviderError('接口未返回数据。');
      const content = await readChatStream(response.body, options.onFirstContent);
      if (!content.trim()) throw new ProviderError('接口未返回有效译文，请检查模型。');
      return { choices: [{ message: { content } }] };
    }
    body = await response.json().catch(() => {
      if (controller.signal.aborted) throw new Error();
      if (response.ok) throw new ProviderError('Expected JSON from /chat/completions. Check the API URL.');
      return {};
    });
  } catch (error) {
    options.signal?.throwIfAborted();
    if (controller.signal.aborted) {
      throw new ProviderError(receivedHeaders
        ? '已收到响应，但 120 秒内未传完。请尝试更快的模型。'
        : '等待接口响应头超过 28 秒。请在设置中测试连接，检查网关和模型。');
    }
    if (error instanceof ProviderError) throw error;
    throw new ProviderError('Could not reach the provider. Check the API URL and network permissions.', true);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    // Do not replay a timeout: the gateway may already have processed the prompt.
    if (stream && [400, 422].includes(response.status) && /\bstream(?:ing)?\b/i.test(body?.error?.message ?? '')) {
      return request(provider, messages, options, false);
    }
    // Only display safe diagnostics on the page. Gateways may echo credentials.
    const hints: Record<number, string> = {
      400: 'Check model and request parameters.',
      401: 'Check the API key.',
      403: 'Check API access.',
      404: 'Check the URL and model.',
      429: 'Check quota or retry later.',
    };
    const message = `Provider request failed (HTTP ${response.status}). ${hints[response.status] ?? 'Check provider status.'}`;
    throw new ProviderError(message, response.status === 429 || response.status >= 500);
  }
  return body;
}

export const openAICompatibleProvider: TranslationProvider = {
  async translate(provider, units, sourceLanguage, targetLanguage, options) {
    const input = units.map((unit) => ({ id: unit.id, text: unit.text }));
    const body = await request(provider, [
      {
        role: 'system',
        content: translationPrompt(sourceLanguage, targetLanguage, options?.refine),
      },
      { role: 'user', content: JSON.stringify(input) },
    ], options);
    const content = contentFromResponse(body);
    return validateResults(parseJsonContent(content), new Set(units.map((unit) => unit.id)));
  },

  async test(provider) {
    const body = await request(provider, [
      { role: 'system', content: 'Reply with the single word OK.' },
      { role: 'user', content: 'Connection test. Reply with OK.' },
    ]);
    if (!contentFromResponse(body).trim()) throw new ProviderError('The provider returned an empty response.');
  },
};

export { endpointFor, parseJsonContent, validateResults };
