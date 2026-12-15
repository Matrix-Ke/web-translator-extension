import { getSettings } from '../shared/storage';
import type { ProviderProfile, TranslationResult, TranslationUnit } from '../shared/translation-types';
import { providerIsConfigured } from '../shared/settings-schema';
import { ProviderError, type TranslationProvider } from './providers/provider';
import { openAICompatibleProvider } from './providers/openai-compatible';

const MAX_RETRIES = 2;

async function withRetry<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof ProviderError) || !error.retryable || attempt >= MAX_RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
}

function providerFor(profile: ProviderProfile): TranslationProvider {
  if (profile.requestMode === 'chat-completions') return openAICompatibleProvider;
  throw new Error(`Unsupported provider request mode: ${profile.requestMode}`);
}

export async function translateUnits(units: TranslationUnit[], refine = false, signal?: AbortSignal): Promise<TranslationResult[]> {
  const settings = await getSettings();
  const profile = settings.providers[settings.activeProvider];
  if (!providerIsConfigured(profile)) throw new Error('Configure an API URL, API key, and model in Settings first.');
  const provider = providerFor(profile);
  return withRetry(() => {
    signal?.throwIfAborted();
    return provider.translate(profile, units, settings.sourceLanguage, settings.targetLanguage, { refine, signal });
  });
}

export async function testProvider(profile: ProviderProfile): Promise<void> {
  if (!providerIsConfigured(profile)) throw new Error('Enter an API URL, API key, and model before testing.');
  await withRetry(() => providerFor(profile).test(profile));
}
