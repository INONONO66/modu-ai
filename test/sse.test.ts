import { describe, expect, test } from 'bun:test';
import { readAnswer } from '../src/sse.ts';
import { parseSse } from '../src/sse.ts';

const stream = (chunks: readonly string[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });

describe('parseSse', () => {
  test('청크 경계와 여러 줄 데이터를 보존한다', async () => {
    const events = [];

    for await (const event of parseSse(
      stream(['event: answer\r\ndata: {"content":"안', '녕"}\r\n\r\ndata: 두 번째\n줄\r\n\r\n']),
    )) {
      events.push(event);
    }

    expect(events).toEqual([
      { event: 'answer', data: { content: '안녕' } },
      { event: 'message', data: '두 번째' },
    ]);
  });
});

describe('readAnswer', () => {
  test('누적 응답 청크가 오면 마지막 완성본을 쓴다', () => {
    const answer = readAnswer([
      { event: 'message', data: { content: '안' } },
      { event: 'message', data: { content: '안녕' } },
    ]);

    expect(answer.text).toBe('안녕');
  });

  test('토큰 델타는 순서대로 합친다', () => {
    const answer = readAnswer([
      { event: 'message', data: { content: '안' } },
      { event: 'message', data: { content: '녕' } },
    ]);

    expect(answer.text).toBe('안녕');
  });

  test('인용 답변이 있으면 스트리밍 조각보다 우선한다', () => {
    const answer = readAnswer([
      { event: 'message', data: { content: '조각' } },
      { event: 'message', data: { description: 'cited_answer', cited_content: '완성된 답변' } },
      { event: 'message', data: { description: 'search_done', done: true } },
    ]);

    expect(answer.text).toBe('완성된 답변');
  });

  test('검색어 강조 태그를 제거한다', () => {
    const answer = readAnswer([
      { event: 'message', data: { content: '<span class="intent-keyword">화성시청</span> 안내' } },
    ]);

    expect(answer.text).toBe('화성시청 안내');
  });

  test('추천 질문과 토큰 사용량을 함께 읽는다', () => {
    const answer = readAnswer([
      {
        event: 'message',
        data: {
          type: 'token_usage',
          content: '',
          tokens: { input_tokens: 13001, output_tokens: 810 },
        },
      },
      {
        event: 'message',
        data: { description: 'answer_done', suggested_questions: ['질문 하나', '질문 둘'] },
      },
    ]);

    expect(answer.suggestedQuestions).toEqual(['질문 하나', '질문 둘']);
    expect(answer.tokens).toEqual({ input: 13001, output: 810 });
  });

  test('답변이 비어 있으면 빈 문자열을 돌려준다', () => {
    const answer = readAnswer([
      { event: 'message', data: { description: 'search_done', done: true } },
    ]);

    expect(answer.text).toBe('');
  });
});
