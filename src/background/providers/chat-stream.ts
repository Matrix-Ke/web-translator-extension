import { ProviderError } from './provider';

interface ChatChunk {
  choices?: Array<{ delta?: { content?: string }; finish_reason?: string }>;
  error?: unknown;
}

// Decode UTF-8 incrementally: both an SSE line and a single character can span reads.
export async function readChatStream(body: ReadableStream<Uint8Array>, onFirstContent?: () => void): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let content = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split(/\r?\n/);
      pending = done ? '' : lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === '[DONE]') return content;
        let chunk: ChatChunk;
        try {
          chunk = JSON.parse(data);
        } catch {
          throw new ProviderError('接口的流式响应格式异常。');
        }
        if (chunk?.error) throw new ProviderError('接口在生成译文时返回错误，请检查模型和额度。');
        const choice = chunk?.choices?.[0];
        if (choice?.finish_reason === 'length') throw new ProviderError('模型输出达到长度上限，译文不完整。');
        if (typeof choice?.delta?.content === 'string' && choice.delta.content) {
          if (!content) onFirstContent?.();
          content += choice.delta.content;
        }
        if (choice?.finish_reason === 'stop') return content;
      }
      if (done) return content;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}
