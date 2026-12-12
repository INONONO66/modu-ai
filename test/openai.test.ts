import { describe, expect, test } from 'bun:test';
import { LlmRouteError } from '../src/core/errors.ts';
import { LlmRouter } from '../src/core/router.ts';
import type {
  CompletionChunk,
  CompletionRequest,
  LlmProvider,
  ModelInfo,
  ProviderStream,
  Target,
} from '../src/core/types.ts';
import { createOpenAiHandler } from '../src/openai.ts';

const alpha: Target = { id: 'alpha.han.kr', name: '알파시청' };

async function* fixtureChunks(): AsyncGenerator<CompletionChunk> {
  yield { type: 'text', text: '테스트 ' };
  yield { type: 'text', text: '답변' };
  yield {
    type: 'end',
    usage: { input: 12, output: 4 },
    sources: [{ title: '민원 안내', url: 'https://example.go.kr/a' }],
    suggestedQuestions: ['다음 질문'],
  };
}

class FixtureProvider implements LlmProvider {
  readonly id = 'fixture';
  readonly requests: CompletionRequest[] = [];

  async listModels(): Promise<readonly ModelInfo[]> {
    return [{ id: 'chat', ownedBy: this.id, targets: 2 }];
  }

  listTargets(query?: string): readonly Target[] {
    return query === undefined || alpha.name.includes(query) ? [alpha] : [];
  }

  async stream(request: CompletionRequest): Promise<ProviderStream> {
    this.requests.push(request);
    if (request.target === 'missing') {
      throw new LlmRouteError('target_not_found', '카탈로그에 없는 기관입니다: missing');
    }
    return { model: 'chat', target: alpha, attempts: 2, chunks: fixtureChunks() };
  }
}

const provider = new FixtureProvider();
const handler = createOpenAiHandler(
  new LlmRouter({ providers: [provider], defaultProvider: 'fixture' }),
);

const post = (body: unknown): Promise<Response> =>
  handler(
    new Request('http://localhost/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

const question = [{ role: 'user', content: '질문' }];

describe('OpenAI compatibility handler', () => {
  test('모델 목록과 기관 목록을 OpenAI 목록 형식으로 반환한다', async () => {
    const models = await handler(new Request('http://localhost/v1/models'));
    const institutions = await handler(new Request('http://localhost/v1/institutions?q=알파'));

    expect(await models.json()).toEqual({
      object: 'list',
      data: [{ id: 'fixture/chat', object: 'model', created: 0, owned_by: 'fixture', targets: 2 }],
    });
    expect(await institutions.json()).toEqual({
      object: 'list',
      data: [{ id: 'alpha.han.kr', object: 'institution', name: '알파시청', provider: 'fixture' }],
    });
  });

  test('채팅 완료 응답에 라우팅 정보와 출처를 함께 담는다', async () => {
    const response = await post({ model: 'fixture/chat', messages: question });

    expect(response.status).toBe(200);
    expect(response.headers.get('x-modu-ai-institution')).toBe('alpha.han.kr');
    expect(response.headers.get('x-modu-ai-attempts')).toBe('2');
    expect(await response.json()).toMatchObject({
      object: 'chat.completion',
      model: 'fixture/chat',
      choices: [
        { index: 0, message: { role: 'assistant', content: '테스트 답변' }, finish_reason: 'stop' },
      ],
      usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 },
      search_results: [{ title: '민원 안내', url: 'https://example.go.kr/a' }],
      related_questions: ['다음 질문'],
    });
  });

  test('stream 요청은 토큰 델타를 순서대로 흘리고 사용량과 종료 표식으로 끝낸다', async () => {
    const response = await post({
      model: 'fixture/chat',
      messages: question,
      stream: true,
      stream_options: { include_usage: true },
    });
    const body = await response.text();
    const frames = body
      .split('\n\n')
      .filter((frame) => frame.startsWith('data: '))
      .map((frame) => frame.slice('data: '.length));
    const chunks = frames.slice(0, -1).map((frame) => JSON.parse(frame));

    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(chunks.map((chunk) => chunk.choices[0]?.delta)).toEqual([
      { role: 'assistant', content: '테스트 ' },
      { content: '답변' },
      {},
      undefined,
    ]);
    expect(chunks[2]).toMatchObject({
      choices: [{ finish_reason: 'stop' }],
      search_results: [{ title: '민원 안내', url: 'https://example.go.kr/a' }],
    });
    expect(chunks[3]).toMatchObject({ choices: [], usage: { total_tokens: 16 } });
    expect(frames.at(-1)).toBe('[DONE]');
  });

  test('텍스트 파트 배열 메시지와 기관 지정을 라우터 요청으로 옮긴다', async () => {
    await post({
      model: 'fixture/chat',
      institution: '알파',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: '첫 줄' },
            { type: 'text', text: '둘째 줄' },
          ],
        },
      ],
    });

    expect(provider.requests.at(-1)).toMatchObject({
      target: '알파',
      messages: [{ role: 'user', content: '첫 줄\n둘째 줄' }],
    });
  });

  test('잘못된 JSON은 400, 없는 기관은 404 target_not_found로 반환한다', async () => {
    const invalid = await post('{');
    const missing = await post({
      model: 'fixture/chat',
      institution: 'missing',
      messages: question,
    });

    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: 'invalid_json' } });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: 'target_not_found' } });
  });
});
