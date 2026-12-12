import { describe, expect, test } from 'bun:test';
import { parseSse, type SseEvent } from '../../src/aipro/sse.ts';

const stream = (chunks: readonly string[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });

describe('parseSse', () => {
  test('청크 경계와 여러 줄 데이터를 보존한다', async () => {
    const events: SseEvent[] = [];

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
