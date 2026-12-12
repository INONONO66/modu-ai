import { AiproProvider, type AiproProviderOptions } from './aipro/provider.ts';
import { LlmRouter } from './core/router.ts';

export type DefaultRouterOptions = {
  readonly aipro?: AiproProviderOptions;
  readonly aliases?: Readonly<Record<string, string>>;
};

export const createDefaultRouter = (options: DefaultRouterOptions = {}): LlmRouter =>
  new LlmRouter({
    providers: [new AiproProvider(options.aipro)],
    defaultProvider: 'aipro',
    aliases: options.aliases,
  });
