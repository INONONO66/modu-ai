import { z } from 'zod';
import { AiproModelUnavailableError, AiproUnavailableError, LlmRouteError } from './errors.ts';
import type { Completion, ModelInfo } from './llm.ts';
import type { LlmRouter } from './llm-router.ts';

const messageSchema = z.object({
  role: z.enum(['system', 'developer', 'user', 'assistant']),
  content: z.string(),
});

const chatCompletionRequestSchema = z.object({
  model: z.string().min(1),
  messages: z.array(messageSchema).min(1),
  stream: z.boolean().optional().default(false),
  institution: z.string().min(1).optional(),
});

type OpenAiError = {
  readonly message: string;
  readonly type: string;
  readonly code: string;
};

const json = (body: unknown, status = 200, headers?: HeadersInit): Response =>
  Response.json(body, headers ? { status, headers } : { status });

const errorResponse = (error: OpenAiError, status: number): Response => json({ error }, status);

const usage = (
  completion: Completion,
): {
  readonly prompt_tokens: number;
  readonly completion_tokens: number;
  readonly total_tokens: number;
} => {
  const promptTokens = completion.usage?.input ?? 0;
  const completionTokens = completion.usage?.output ?? 0;
  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: promptTokens + completionTokens,
  };
};

const routeHeaders = (completion: Completion): Headers => {
  const headers = new Headers();
  headers.set('x-modu-ai-provider', completion.provider);
  headers.set('x-modu-ai-institution', completion.target);
  headers.set('x-modu-ai-attempts', String(completion.attempts));
  return headers;
};

const chatResponse = (completion: Completion): Response => {
  const id = `chatcmpl-${crypto.randomUUID()}`;
  return json(
    {
      id,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1_000),
      model: completion.model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: completion.text },
          finish_reason: 'stop',
        },
      ],
      usage: usage(completion),
    },
    200,
    routeHeaders(completion),
  );
};

const streamResponse = (completion: Completion): Response => {
  const id = `chatcmpl-${crypto.randomUUID()}`;
  const created = Math.floor(Date.now() / 1_000);
  const chunks = [
    {
      id,
      object: 'chat.completion.chunk',
      created,
      model: completion.model,
      choices: [
        {
          index: 0,
          delta: { role: 'assistant', content: completion.text },
          finish_reason: null,
        },
      ],
    },
    {
      id,
      object: 'chat.completion.chunk',
      created,
      model: completion.model,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    },
  ];
  const body = `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('')}data: [DONE]\n\n`;
  const headers = routeHeaders(completion);
  headers.set('content-type', 'text/event-stream; charset=utf-8');
  headers.set('cache-control', 'no-cache');
  return new Response(body, { headers });
};

const modelResponse = (models: readonly ModelInfo[]): Response =>
  json({
    object: 'list',
    data: models.map((model) => ({
      id: model.id,
      object: 'model',
      created: 0,
      owned_by: model.ownedBy,
      targets: model.targets,
    })),
  });

const mapError = (error: unknown): Response => {
  if (error instanceof LlmRouteError || error instanceof AiproModelUnavailableError) {
    return errorResponse(
      { message: error.message, type: 'invalid_request_error', code: 'model_not_found' },
      404,
    );
  }
  if (error instanceof AiproUnavailableError) {
    return errorResponse(
      { message: error.message, type: 'server_error', code: 'provider_unavailable' },
      503,
    );
  }
  if (error instanceof DOMException && error.name === 'AbortError') {
    return errorResponse(
      { message: '요청이 취소되었습니다.', type: 'request_error', code: 'request_aborted' },
      499,
    );
  }
  return errorResponse(
    {
      message: error instanceof Error ? error.message : String(error),
      type: 'server_error',
      code: 'internal_error',
    },
    500,
  );
};

export const createOpenAiHandler =
  (router: LlmRouter) =>
  async (request: Request): Promise<Response> => {
    const url = new URL(request.url);

    try {
      if (request.method === 'GET' && url.pathname === '/health') {
        return json({ status: 'ok' });
      }
      if (request.method === 'GET' && url.pathname === '/v1/models') {
        return modelResponse(await router.listModels(request.signal));
      }
      if (request.method !== 'POST' || url.pathname !== '/v1/chat/completions') {
        return errorResponse(
          {
            message: `지원하지 않는 경로입니다: ${request.method} ${url.pathname}`,
            type: 'invalid_request_error',
            code: 'route_not_found',
          },
          404,
        );
      }

      let body: unknown;
      try {
        body = await request.json();
      } catch (error) {
        if (error instanceof SyntaxError) {
          return errorResponse(
            {
              message: '요청 본문이 올바른 JSON이 아닙니다.',
              type: 'invalid_request_error',
              code: 'invalid_json',
            },
            400,
          );
        }
        throw error;
      }
      const parsed = chatCompletionRequestSchema.safeParse(body);
      if (!parsed.success) {
        return errorResponse(
          {
            message: z.prettifyError(parsed.error),
            type: 'invalid_request_error',
            code: 'invalid_request',
          },
          400,
        );
      }

      const completion = await router.complete({
        model: parsed.data.model,
        messages: parsed.data.messages,
        ...(parsed.data.institution ? { target: parsed.data.institution } : {}),
        signal: request.signal,
      });
      return parsed.data.stream ? streamResponse(completion) : chatResponse(completion);
    } catch (error) {
      // no-excuse-ok: catch - HTTP boundary converts typed failures into OpenAI error objects.
      return mapError(error);
    }
  };
