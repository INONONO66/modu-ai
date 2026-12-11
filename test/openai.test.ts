import { describe, expect, test } from 'bun:test';
import type { CompletionInput, LlmProvider, ModelInfo, ProviderCompletion } from '../src/llm.ts';
import { LlmRouter } from '../src/llm-router.ts';
import { createOpenAiHandler } from '../src/openai.ts';

class OpenAiFixtureProvider implements LlmProvider {
  readonly id = 'fixture';

  async listModels(): Promise<readonly ModelInfo[]> {
    return [{ id: 'chat', ownedBy: this.id, targets: 2 }];
  }

  async complete(_input: CompletionInput): Promise<ProviderCompletion> {
    return {
      model: 'chat',
      text: '테스트 답변',
      target: 'alpha.han.kr',
      targetName: '알파시',
      attempts: 2,
      usage: { input: 12, output: 4 },
      suggestedQuestions: [],
    };
  }
}

const handler = createOpenAiHandler(
  new LlmRouter({
    providers: [new OpenAiFixtureProvider()],
    defaultProvider: 'fixture',
  }),
);

describe('OpenAI compatibility handler', () => {
  test('모델 목록을 OpenAI 목록 형식으로 반환한다', async () => {
    const response = await handler(new Request('http://localhost/v1/models'));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      object: 'list',
      data: [
        {
          id: 'fixture/chat',
          object: 'model',
          created: 0,
          owned_by: 'fixture',
          targets: 2,
        },
      ],
    });
  });

  test('채팅 완료 응답과 실제 라우팅 정보를 함께 반환한다', async () => {
    const response = await handler(
      new Request('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'fixture/chat',
          messages: [{ role: 'user', content: '질문' }],
        }),
      }),
    );

    const body = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get('x-modu-ai-institution')).toBe('alpha.han.kr');
    expect(response.headers.get('x-modu-ai-attempts')).toBe('2');
    expect(body).toMatchObject({
      object: 'chat.completion',
      model: 'fixture/chat',
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: '테스트 답변' },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 },
    });
  });

  test('stream 요청은 OpenAI SSE 종료 표식을 포함한다', async () => {
    const response = await handler(
      new Request('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'fixture/chat',
          messages: [{ role: 'user', content: '질문' }],
          stream: true,
        }),
      }),
    );

    const body = await response.text();
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(body).toContain('"object":"chat.completion.chunk"');
    expect(body).toEndWith('data: [DONE]\n\n');
  });

  test('잘못된 JSON은 서버 오류가 아닌 400 요청 오류로 반환한다', async () => {
    const response = await handler(
      new Request('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{',
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: 'invalid_json' },
    });
  });
});
