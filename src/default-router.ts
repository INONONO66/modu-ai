import { AiproProvider } from './aipro-provider.ts';
import { LlmRouter } from './llm-router.ts';
import type { RouterOptions } from './router.ts';

type DefaultRouterOptions = {
  readonly aipro?: Omit<RouterOptions, 'candidates'>;
  readonly aliases?: Readonly<Record<string, string>>;
};

export const createDefaultRouter = (options: DefaultRouterOptions = {}): LlmRouter =>
  new LlmRouter({
    providers: [new AiproProvider(options.aipro ? { router: options.aipro } : {})],
    defaultProvider: 'aipro',
    ...(options.aliases ? { aliases: options.aliases } : {}),
  });
