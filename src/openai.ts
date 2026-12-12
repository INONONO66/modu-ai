import { z } from 'zod';
import {
  LlmRequestError,
  LlmRouteError,
  UpstreamUnavailableError,
  describeError,
} from './core/errors.ts';
import type { LlmRouter, RoutedTarget } from './core/router.ts';
import type { Completion, CompletionStream, ModelInfo, Source, Usage } from './core/types.ts';

const textPartSchema = z.object({ type: z.literal('text'), text: z.string() });

const messageSchema = z.object({
  role: z.enum(['system', 'developer', 'user', 'assistant']),
  content: z.union([
    z.string(),
    z.array(textPartSchema).transform((parts) => parts.map((part) => part.text).join('\n')),
  ]),
});

const chatCompletionRequestSchema = z.object({
  model: z.string().min(1),
  messages: z.array(messageSchema).min(1),
  stream: z.boolean().default(false),
  stream_options: z.object({ include_usage: z.boolean().default(false) }).nullish(),
  institution: z.string().min(1).optional(),
});

type ErrorBody = {
  readonly message: string;
  readonly type: string;
  readonly code: string;
};

type Failure = {
  readonly status: number;
  readonly error: ErrorBody;
};

const failureOf = (error: unknown): Failure => {
  if (error instanceof LlmRequestError) {
    return {
      status: 400,
      error: { message: error.message, type: 'invalid_request_error', code: 'invalid_request' },
    };
  }
  if (error instanceof LlmRouteError) {
    return {
      status: 404,
      error: { message: error.message, type: 'invalid_request_error', code: error.code },
    };
  }
  if (error instanceof UpstreamUnavailableError) {
    return {
      status: 503,
      error: { message: error.message, type: 'server_error', code: 'provider_unavailable' },
    };
  }
  if (error instanceof DOMException && error.name === 'AbortError') {
    return {
      status: 499,
      error: { message: '요청이 취소되었습니다.', type: 'request_error', code: 'request_aborted' },
    };
  }
  return {
    status: 500,
    error: { message: describeError(error), type: 'server_error', code: 'internal_error' },
  };
};

const failureResponse = (error: unknown): Response => {
  const { status, error: body } = failureOf(error);
  return Response.json({ error: body }, { status });
};

const invalidRequest = (message: string, code: string, status = 400): Response =>
  Response.json({ error: { message, type: 'invalid_request_error', code } }, { status });

const usageBody = (usage: Usage | null) => {
  const promptTokens = usage?.input ?? 0;
  const completionTokens = usage?.output ?? 0;
  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: promptTokens + completionTokens,
  };
};

const searchResults = (sources: readonly Source[]) =>
  sources.map((source) => ({ title: source.title, url: source.url }));

const routeHeaders = (route: Omit<CompletionStream, 'chunks' | 'model'>): Headers =>
  new Headers({
    'x-modu-ai-provider': route.provider,
    'x-modu-ai-institution': route.target.id,
    'x-modu-ai-attempts': String(route.attempts),
  });

const completionId = (): string => `chatcmpl-${crypto.randomUUID()}`;

const unixNow = (): number => Math.floor(Date.now() / 1_000);

const chatResponse = (completion: Completion): Response =>
  Response.json(
    {
      id: completionId(),
      object: 'chat.completion',
      created: unixNow(),
      model: completion.model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: completion.text },
          finish_reason: 'stop',
        },
      ],
      usage: usageBody(completion.usage),
      search_results: searchResults(completion.sources),
      related_questions: completion.suggestedQuestions,
    },
    { headers: routeHeaders(completion) },
  );

const encoder = new TextEncoder();

const sseFrame = (payload: unknown): Uint8Array =>
  encoder.encode(`data: ${JSON.stringify(payload)}\n\n`);

const streamResponse = (stream: CompletionStream, includeUsage: boolean): Response => {
  const id = completionId();
  const created = unixNow();
  const frame = (choices: readonly unknown[], extra: Readonly<Record<string, unknown>> = {}) =>
    sseFrame({
      id,
      object: 'chat.completion.chunk',
      created,
      model: stream.model,
      choices,
      ...extra,
    });
  const iterator = stream.chunks[Symbol.asyncIterator]();
  let first = true;

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await iterator.next();
        if (next.done) {
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
          return;
        }

        const chunk = next.value;
        if (chunk.type === 'text') {
          const delta = first
            ? { role: 'assistant', content: chunk.text }
            : { content: chunk.text };
          first = false;
          controller.enqueue(frame([{ index: 0, delta, finish_reason: null }]));
          return;
        }

        controller.enqueue(
          frame([{ index: 0, delta: {}, finish_reason: 'stop' }], {
            search_results: searchResults(chunk.sources),
            related_questions: chunk.suggestedQuestions,
          }),
        );
        if (includeUsage) controller.enqueue(frame([], { usage: usageBody(chunk.usage) }));
      } catch (error) {
        // no-excuse-ok: catch - headers are already sent, so mid-stream failures become an SSE error frame.
        controller.enqueue(sseFrame({ error: failureOf(error).error }));
        controller.close();
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });

  const headers = routeHeaders(stream);
  headers.set('content-type', 'text/event-stream; charset=utf-8');
  headers.set('cache-control', 'no-cache');
  return new Response(body, { headers });
};

const modelsResponse = (models: readonly ModelInfo[]): Response =>
  Response.json({
    object: 'list',
    data: models.map((model) => ({
      id: model.id,
      object: 'model',
      created: 0,
      owned_by: model.ownedBy,
      targets: model.targets,
    })),
  });

const institutionsResponse = (targets: readonly RoutedTarget[]): Response =>
  Response.json({
    object: 'list',
    data: targets.map((target) => ({
      id: target.id,
      object: 'institution',
      name: target.name,
      provider: target.provider,
    })),
  });

const chatCompletion = async (router: LlmRouter, request: Request): Promise<Response> => {
  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    if (error instanceof SyntaxError) {
      return invalidRequest('요청 본문이 올바른 JSON이 아닙니다.', 'invalid_json');
    }
    throw error;
  }

  const parsed = chatCompletionRequestSchema.safeParse(body);
  if (!parsed.success) {
    return invalidRequest(z.prettifyError(parsed.error), 'invalid_request');
  }

  const completionRequest = {
    model: parsed.data.model,
    messages: parsed.data.messages,
    target: parsed.data.institution,
    signal: request.signal,
  };
  if (parsed.data.stream) {
    return streamResponse(
      await router.stream(completionRequest),
      parsed.data.stream_options?.include_usage ?? false,
    );
  }
  return chatResponse(await router.complete(completionRequest));
};

export const createOpenAiHandler =
  (router: LlmRouter) =>
  async (request: Request): Promise<Response> => {
    const url = new URL(request.url);

    try {
      if (request.method === 'GET') {
        switch (url.pathname) {
          case '/health':
            return Response.json({ status: 'ok' });
          case '/v1/models':
            return modelsResponse(await router.listModels());
          case '/v1/institutions':
            return institutionsResponse(router.listTargets(url.searchParams.get('q') ?? undefined));
        }
      }
      if (request.method === 'POST' && url.pathname === '/v1/chat/completions') {
        return await chatCompletion(router, request);
      }
      return invalidRequest(
        `지원하지 않는 경로입니다: ${request.method} ${url.pathname}`,
        'route_not_found',
        404,
      );
    } catch (error) {
      // no-excuse-ok: catch - HTTP boundary converts typed failures into OpenAI error objects.
      return failureResponse(error);
    }
  };
