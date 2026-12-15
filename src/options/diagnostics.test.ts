import { afterEach, describe, expect, it, vi } from 'vitest';
import { mergeSettings } from '../shared/settings-schema';
import { benchmark, companyModels } from './diagnostics';

const { providers } = mergeSettings(undefined);
const company = { ...providers.company, baseUrl: 'http://example.test:8317/v1', apiKey: 'mock-company' };

describe('translation diagnostics', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lists the exact GLM identifier before other models and keeps manual settings', async () => {
    const mock = vi.fn(async () => Response.json({ data: [{ id: 'A' }, { id: 'GLM-5.4-test' }, {id:'A'}] }));
    vi.stubGlobal('fetch', mock);
    await expect(companyModels(company)).resolves.toEqual(['GLM-5.4-test','A']);
    expect(mock).toHaveBeenCalledWith('http://example.test:8317/v1/models', expect.objectContaining({
      headers: { Authorization: 'Bearer mock-company' },
    }));
    expect(company.model).toBe('');
  });

  it('compares the same input, isolating keys and the DeepSeek thinking switch', async () => {
    const requests: string[] = [];
    const mock = vi.fn(async (url, options) => {
      const body = JSON.parse(options.body);
      const input = body.messages[1].content;
      requests.push(input);
      if (url === 'https://api.deepseek.com/chat/completions') {
        expect(body.model).toBe('deepseek-flash');
        expect(body.thinking).toEqual({type:'disabled'});
        expect(options.headers.Authorization).toBe('Bearer mock-deepseek');
      } else {
        expect(url).toBe('http://example.test:8317/v1/chat/completions');
        expect(body.thinking).toBeUndefined();
        expect(options.headers.Authorization).toBe('Bearer mock-company');
      }
      const translations = JSON.parse(input).map(({id}: {id:string}) => ({id,text:'译文'}));
      const chunk = {choices:[{delta:{content:JSON.stringify({translations})}}]};
      return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n', {headers:{'Content-Type':'text/event-stream'}});
    });
    vi.stubGlobal('fetch', mock);
    await benchmark({...company,model:'GLM-5.4-test'});
    const result = await benchmark({...providers.deepseek,apiKey:'mock-deepseek'});
    expect(requests).toHaveLength(2);
    expect(requests[0]).toBe(requests[1]);
    expect(result.first).toBeLessThanOrEqual(result.total);
    expect(result.preview).toBe('译文');
    expect(result.length).toBeGreaterThan(700);
  });
});
