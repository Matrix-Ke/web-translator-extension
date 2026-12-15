import { endpointFor, openAICompatibleProvider } from '../background/providers/openai-compatible';
import type { ProviderProfile } from '../shared/translation-types';

const sample = [
  'A robot arm must move from a starting position to a target while avoiding contact with the objects on a crowded table. The planner first constructs several candidate paths and checks the distance between each link and the surrounding obstacles.',
  'We compare the methods using the same initial conditions. Each trial records the planning time, the final position error and the maximum joint acceleration. A shorter path does not always produce a faster motion because the controller must respect velocity and acceleration limits.',
  'The results show why reporting only the mean can hide occasional slow trials. We therefore report the median and the ninety-fifth percentile alongside the success rate. All measurements exclude the time required to initialize the device.',
].map((text, i) => ({ id: 'unit-' + i + '-0', text }));

export async function benchmark(provider: ProviderProfile) {
  let first: number | undefined;
  const start = performance.now();
  const results = await openAICompatibleProvider.translate(provider, sample, 'auto', 'Chinese (Simplified)', {
    onFirstContent: () => { first = performance.now() - start; },
  });
  return {
    model: provider.model, provider: provider.name, first, total: performance.now() - start,
    preview: results[0].text, length: sample.reduce((n, unit) => n + unit.text.length, 0),
  };
}

export async function companyModels(provider: ProviderProfile): Promise<string[]> {
  if (provider.id !== 'company') throw new Error('请选择公司接口。');
  const url = endpointFor(provider.baseUrl).replace(/\/chat\/completions$/, '/models');
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + provider.apiKey, ...provider.customHeaders },
    signal: AbortSignal.timeout(12000), redirect: 'error',
  });
  if (!response.ok) throw new Error(`无法获取模型列表（HTTP ${response.status}），请手动输入模型 ID。`);
  const { data } = await response.json();
  const ids: string[] = Array.isArray(data) ? data.map(item => item?.id).filter(id => typeof id === 'string' && id) : [];
  if (!ids.length) throw new Error('网关未返回模型列表，请手动输入模型 ID。');
  return [...new Set(ids)].sort((a, b) => Number(/glm/i.test(b)) - Number(/glm/i.test(a)) || a.localeCompare(b));
}
