import { z } from 'zod';
import { createDefaultRouter } from './default-router.ts';
import { AiproModelUnavailableError, AiproUnavailableError } from './errors.ts';

function usage(): never {
  console.error('사용법: bun run ask -- [--to <기관>] [--model <모델ID>] <질문>');
  console.error('예시: bun run ask -- "여권 발급 방법 알려줘"');
  console.error('예시: bun run ask -- --to hscity "화성시청 청사 주소"');
  process.exit(2);
}

const tokens = process.argv.slice(2);
const flags = new Map<string, string>();
const words: string[] = [];

for (let index = 0; index < tokens.length; index += 1) {
  const token = tokens[index];
  if (token === '--to' || token === '--model') {
    const value = tokens[index + 1];
    if (value === undefined) usage();
    flags.set(token, value);
    index += 1;
    continue;
  }
  if (token !== undefined) words.push(token);
}

const query = words.join(' ').trim();
if (query === '') usage();

const selector = flags.get('--to');
const model = flags.get('--model') ?? 'auto';
const visitorId = z.string().min(1).safeParse(process.env['AIPRO_VISITOR_ID']);

const router = createDefaultRouter({
  aipro: visitorId.success ? { visitorId: { kind: 'stable' as const, value: visitorId.data } } : {},
});

try {
  const answer = await router.complete({
    model,
    messages: [{ role: 'user', content: query }],
    ...(selector ? { target: selector } : {}),
  });
  console.log(answer.text);
  console.error(
    `\n[모델: ${answer.model}, 답변 기관: ${answer.targetName} (${answer.target}), 시도 ${answer.attempts}회]`,
  );
} catch (error) {
  // no-excuse-ok: catch - CLI boundary maps all failures to a nonzero exit.
  if (error instanceof AiproUnavailableError || error instanceof AiproModelUnavailableError) {
    console.error(error.message);
    for (const failure of error.failures.slice(0, 5)) console.error(`- ${failure}`);
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exit(1);
}
