import { parseArgs } from 'node:util';
import { z } from 'zod';
import { LlmRouteError, UpstreamUnavailableError, describeError } from './core/errors.ts';
import type { LlmRouter } from './core/router.ts';
import type { CompletionChunk } from './core/types.ts';
import { createDefaultRouter } from './default-router.ts';
import { createOpenAiHandler } from './openai.ts';

const USAGE = `사용법:
  bun run ask -- [--to <기관>] [--model <모델>] <질문>   공공기관 AI 검색으로 질문
  bun run institutions -- [검색어]                      연결된 기관 찾기
  bun run models                                       모델별 제공 기관 수
  bun run serve                                        OpenAI 호환 API 서버

예시:
  bun run ask -- "여권 발급 절차를 알려줘"
  bun run ask -- --to 화성 "시청 민원실 운영시간"
  bun run ask -- --model gpt-6-sol "청년 월세 지원 조건"`;

const serverConfigSchema = z.object({
  hostname: z.string().min(1),
  port: z.coerce.number().int().min(0).max(65_535),
});

const exitWith = (message: string, code: number): never => {
  console.error(message);
  process.exit(code);
};

const routerFromEnv = (): LlmRouter => {
  const visitorId = process.env['AIPRO_VISITOR_ID']?.trim();
  return createDefaultRouter(
    visitorId ? { aipro: { visitorId: { kind: 'stable', value: visitorId } } } : {},
  );
};

const ask = async (query: string, target: string | undefined, model: string): Promise<void> => {
  if (query === '') exitWith(USAGE, 2);

  const stream = await routerFromEnv().stream({
    model,
    target,
    messages: [{ role: 'user', content: query }],
  });

  let end: Extract<CompletionChunk, { readonly type: 'end' }> | undefined;
  for await (const chunk of stream.chunks) {
    if (chunk.type === 'text') process.stdout.write(chunk.text);
    else end = chunk;
  }
  process.stdout.write('\n');

  if (end && end.sources.length > 0) {
    console.error('\n출처:');
    end.sources.forEach((source, index) => {
      console.error(`  [${index + 1}] ${source.title}${source.url ? ` - ${source.url}` : ''}`);
    });
  }
  if (end && end.suggestedQuestions.length > 0) {
    console.error('\n이어서 물어볼 만한 질문:');
    for (const question of end.suggestedQuestions) console.error(`  - ${question}`);
  }
  console.error(
    `\n[모델 ${stream.model} · ${stream.target.name} (${stream.target.id}) · 시도 ${stream.attempts}회]`,
  );
};

const listInstitutions = (query: string): void => {
  const targets = routerFromEnv().listTargets(query === '' ? undefined : query);
  if (targets.length === 0) exitWith(`'${query}'와 일치하는 기관이 없습니다.`, 1);

  console.log('NAME\tHOST');
  for (const target of targets) console.log(`${target.name}\t${target.id}`);
};

const listModels = async (): Promise<void> => {
  const models = await routerFromEnv().listModels();
  console.log('MODEL\tTARGETS');
  for (const model of models) console.log(`${model.id}\t${model.targets}`);
};

const serve = (): void => {
  const config = serverConfigSchema.parse({
    hostname: process.env['MODU_AI_HOST'] ?? '127.0.0.1',
    port: process.env['MODU_AI_PORT'] ?? process.env['PORT'] ?? 8787,
  });
  const server = Bun.serve({
    hostname: config.hostname,
    port: config.port,
    idleTimeout: 255,
    fetch: createOpenAiHandler(routerFromEnv()),
  });
  console.error(`modu-ai OpenAI 호환 API: ${server.url}`);
};

const parseCli = () => {
  try {
    return parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      options: {
        to: { type: 'string' },
        model: { type: 'string', default: 'auto' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    // no-excuse-ok: catch - CLI boundary turns argument errors into usage output.
    return exitWith(`${describeError(error)}\n\n${USAGE}`, 2);
  }
};

const { values, positionals } = parseCli();
const [command, ...words] = positionals;
const text = words.join(' ').trim();

try {
  switch (command) {
    case 'ask':
      await ask(text, values.to, values.model);
      break;
    case 'institutions':
      listInstitutions(text);
      break;
    case 'models':
      await listModels();
      break;
    case 'serve':
      serve();
      break;
    default:
      exitWith(USAGE, values.help ? 0 : 2);
  }
} catch (error) {
  // no-excuse-ok: catch - CLI boundary maps all failures to a nonzero exit.
  console.error(describeError(error));
  if (error instanceof UpstreamUnavailableError || error instanceof LlmRouteError) {
    for (const failure of error.failures.slice(0, 5)) console.error(`- ${failure}`);
  }
  process.exit(1);
}
