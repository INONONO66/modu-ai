import { describe, expect, test } from 'bun:test';
import { LlmRouteError } from '../src/errors.ts';
import type { CompletionInput, LlmProvider, ModelInfo, ProviderCompletion } from '../src/llm.ts';
import { LlmRouter } from '../src/llm-router.ts';

class FixedProvider implements LlmProvider {
  readonly id: string;
  readonly #responseModel: string;

  constructor(id: string, responseModel: string) {
    this.id = id;
    this.#responseModel = responseModel;
  }

  async listModels(): Promise<readonly ModelInfo[]> {
    return [{ id: this.#responseModel, ownedBy: this.id, targets: 1 }];
  }

  async complete(_input: CompletionInput): Promise<ProviderCompletion> {
    return {
      model: this.#responseModel,
      text: `${this.id} 응답`,
      target: `${this.id}.example`,
      targetName: this.id,
      attempts: 1,
      usage: null,
      suggestedQuestions: [],
    };
  }
}

describe('LlmRouter', () => {
  test('모델 별칭이 지정한 프로바이더로 요청을 보낸다', async () => {
    const router = new LlmRouter({
      providers: [new FixedProvider('alpha', 'model-a'), new FixedProvider('beta', 'model-b')],
      defaultProvider: 'alpha',
      aliases: { smart: 'beta/model-b' },
    });

    const result = await router.complete({
      model: 'smart',
      messages: [{ role: 'user', content: '질문' }],
    });

    expect(result.provider).toBe('beta');
    expect(result.model).toBe('beta/model-b');
    expect(result.text).toBe('beta 응답');
  });

  test('모델 목록의 ID에 프로바이더 이름을 붙여 충돌을 막는다', async () => {
    const router = new LlmRouter({
      providers: [new FixedProvider('alpha', 'shared'), new FixedProvider('beta', 'shared')],
      defaultProvider: 'alpha',
    });

    const models = await router.listModels();

    expect(models.map((model) => model.id)).toEqual(['alpha/shared', 'beta/shared']);
  });

  test('등록되지 않은 프로바이더 경로를 거부한다', async () => {
    const router = new LlmRouter({
      providers: [new FixedProvider('alpha', 'model-a')],
      defaultProvider: 'alpha',
    });

    const result = router.complete({
      model: 'missing/model-a',
      messages: [{ role: 'user', content: '질문' }],
    });

    await expect(result).rejects.toBeInstanceOf(LlmRouteError);
  });
});
