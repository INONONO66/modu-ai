import { streamEventSchema, type StreamEvent, type TokenUsage } from './types.ts';

const parseData = (value: string): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const parseBlock = (block: string): StreamEvent | undefined => {
  let event = 'message';
  const data: string[] = [];

  for (const line of block.split('\n')) {
    if (line.startsWith(':')) continue;
    const separator = line.indexOf(':');
    const field = separator === -1 ? line : line.slice(0, separator);
    const value = separator === -1 ? '' : line.slice(separator + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    if (field === 'data') data.push(value);
  }

  const joined = data.join('\n');
  if (joined === '' || joined === '[DONE]') return undefined;
  return streamEventSchema.parse({ event, data: parseData(joined) });
};

export async function* parseSse(stream: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true }).replaceAll('\r\n', '\n');

      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const event = parseBlock(block);
        if (event) yield event;
        boundary = buffer.indexOf('\n\n');
      }
    }

    buffer += decoder.decode();
    const finalEvent = parseBlock(buffer);
    if (finalEvent) yield finalEvent;
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

type Payload = Record<string, unknown>;

const payloadOf = (value: unknown): Payload | undefined =>
  typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value))
    : undefined;

const stringsOf = (value: unknown): readonly string[] | undefined =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : undefined;

const mergeChunk = (current: string, chunk: string): string => {
  if (current === '') return chunk;
  if (chunk.startsWith(current)) return chunk;
  return current + chunk;
};

const stripHighlight = (value: string): string =>
  value
    .replaceAll('<span class="intent-keyword">', '')
    .replaceAll("<span class='intent-keyword'>", '')
    .replaceAll('</span>', '');

export type AnswerParts = {
  readonly text: string;
  readonly suggestedQuestions: readonly string[];
  readonly tokens: TokenUsage | null;
};

export const readAnswer = (events: readonly StreamEvent[]): AnswerParts => {
  let streamed = '';
  let cited = '';
  let suggestedQuestions: readonly string[] = [];
  let tokens: TokenUsage | null = null;

  for (const { data } of events) {
    const payload = payloadOf(data);
    if (!payload) continue;

    if (typeof payload['content'] === 'string' && payload['content'] !== '') {
      streamed = mergeChunk(streamed, payload['content']);
    }
    if (typeof payload['cited_content'] === 'string' && payload['cited_content'] !== '') {
      cited = payload['cited_content'];
    }
    const suggestions = stringsOf(payload['suggested_questions']);
    if (suggestions && suggestions.length > 0) suggestedQuestions = suggestions;
    const usage = payloadOf(payload['tokens']);
    if (typeof usage?.['input_tokens'] === 'number' && typeof usage['output_tokens'] === 'number') {
      tokens = { input: usage['input_tokens'], output: usage['output_tokens'] };
    }
  }

  return {
    text: stripHighlight(cited === '' ? streamed : cited),
    suggestedQuestions,
    tokens,
  };
};
