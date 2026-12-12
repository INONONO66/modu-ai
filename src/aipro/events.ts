import type { CompletionChunk, Source, Usage } from '../core/types.ts';
import type { SseEvent } from './sse.ts';

type Payload = Readonly<Record<string, unknown>>;

const isPayload = (value: unknown): value is Payload =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const parseJson = (value: string): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
};

const usageOf = (value: unknown): Usage | null => {
  const tokens = typeof value === 'string' ? parseJson(value) : value;
  if (!isPayload(tokens)) return null;
  const input = tokens['input_tokens'];
  const output = tokens['output_tokens'];
  return typeof input === 'number' && typeof output === 'number' ? { input, output } : null;
};

const sourcesOf = (value: unknown): readonly Source[] => {
  if (!Array.isArray(value)) return [];
  return value.filter(isPayload).flatMap((citation) => {
    const title = citation['title'];
    const url = citation['url'];
    if (typeof title !== 'string' || title === '') return [];
    return [{ title, url: typeof url === 'string' && url !== '' ? url : null }];
  });
};

const stringsOf = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item !== '')
    : [];

export async function* toChunks(events: AsyncIterable<SseEvent>): AsyncGenerator<CompletionChunk> {
  let answered = false;
  let usage: Usage | null = null;
  let sources: readonly Source[] = [];
  let suggestedQuestions: readonly string[] = [];

  for await (const { data } of events) {
    if (!isPayload(data)) continue;

    const content = data['content'];
    if (typeof content === 'string' && content !== '') {
      answered = true;
      yield { type: 'text', text: content };
    }
    usage = usageOf(data['tokens']) ?? usage;
    const cited = sourcesOf(data['citations']);
    if (cited.length > 0) sources = cited;
    const suggestions = stringsOf(data['suggested_questions']);
    if (suggestions.length > 0) suggestedQuestions = suggestions;
    if (data['done'] === true) break;
  }

  if (answered) yield { type: 'end', usage, sources, suggestedQuestions };
}
