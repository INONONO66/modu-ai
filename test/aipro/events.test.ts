import { describe, expect, test } from 'bun:test';
import { toChunks } from '../../src/aipro/events.ts';
import type { SseEvent } from '../../src/aipro/sse.ts';
import type { CompletionChunk } from '../../src/core/types.ts';

async function* events(...payloads: readonly unknown[]): AsyncGenerator<SseEvent> {
  for (const data of payloads) yield { event: 'message', data };
}

const collect = async (chunks: AsyncIterable<CompletionChunk>): Promise<CompletionChunk[]> => {
  const collected: CompletionChunk[] = [];
  for await (const chunk of chunks) collected.push(chunk);
  return collected;
};

describe('toChunks', () => {
  test('본문 델타를 그대로 흘리고 끝에서 사용량·출처·추천 질문을 모아 보낸다', async () => {
    const chunks = await collect(
      toChunks(
        events(
          { type: 'RAG', description: 'search', web_title: ['검색 결과'] },
          { content: '안', done: false, description: 'main_content' },
          { content: '녕', done: false, description: 'main_content' },
          { content: '', type: 'token_usage', tokens: '{"input_tokens":4792,"output_tokens":171}' },
          {
            content: '',
            description: 'cited_answer',
            cited_content: '안녕[1]',
            citations: [
              { index: 1, title: '민원 안내', url: 'https://example.go.kr/a' },
              { index: 2, title: '게시글', url: '' },
            ],
          },
          { content: '', description: 'answer_done', suggested_questions: ['다음 질문'] },
          { content: '', done: true, description: 'search_done' },
          { content: '종료 뒤 이벤트' },
        ),
      ),
    );

    expect(chunks).toEqual([
      { type: 'text', text: '안' },
      { type: 'text', text: '녕' },
      {
        type: 'end',
        usage: { input: 4792, output: 171 },
        sources: [
          { title: '민원 안내', url: 'https://example.go.kr/a' },
          { title: '게시글', url: null },
        ],
        suggestedQuestions: ['다음 질문'],
      },
    ]);
  });

  test('토큰 사용량이 객체로 와도 읽는다', async () => {
    const chunks = await collect(
      toChunks(
        events(
          { content: '답변' },
          { content: '', tokens: { input_tokens: 10, output_tokens: 3 } },
          { done: true },
        ),
      ),
    );

    expect(chunks.at(-1)).toMatchObject({ type: 'end', usage: { input: 10, output: 3 } });
  });

  test('답변 본문이 없으면 아무 청크도 내보내지 않는다', async () => {
    const chunks = await collect(
      toChunks(events({ content: '', done: true, description: 'search_done' })),
    );

    expect(chunks).toEqual([]);
  });
});
