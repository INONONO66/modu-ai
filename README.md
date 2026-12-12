# modu-ai

**대한민국 정부·지자체·공공기관 정보를 쉽게 검색하기 위한 오픈소스 프로젝트입니다.**

여권 재발급 서류, 민원실 운영시간, 청년 지원 정책 같은 정부 정보는 기관 홈페이지마다 흩어져 있고,
기관마다 마련한 AI 검색도 그 기관 사이트에서만 쓸 수 있습니다. modu-ai(모두의 AI)는 전국 64개
기관의 AI 검색을 한곳에 모아, 터미널 한 줄이나 OpenAI 호환 API 하나로 물어볼 수 있게 합니다.
답변에는 근거가 된 기관 자료의 출처와 이어서 물어볼 만한 질문이 함께 옵니다.

- **한곳에서 검색**: 시청·구청·도청·중앙부처·공공기관 64곳을 이름으로 찾고 바로 질문합니다.
- **기관을 골라서 검색**: `--to 화성`처럼 지역·기관을 정하면 그 기관 자료로 답합니다.
- **앱에 붙이기 쉬움**: OpenAI 호환 API라서 기존 챗봇 클라이언트와 SDK를 그대로 씁니다.
- **끊기지 않는 응답**: 내부는 LLM 라우터처럼 동작해 기관 선택, 재시도, 장애 전환, 쿨다운,
  토큰 스트리밍을 알아서 처리합니다.

> 정부나 각 기관이 운영하는 공식 서비스가 아닌 비공식 프로젝트이며, 사용에 따른 책임은 전적으로 사용자에게
> 있습니다. 면책 조항과 게시 중단 요청 방법은 [고지](#고지)를 확인하세요.

## 빠르게 시작하기

[Bun](https://bun.sh)이 필요합니다 (1.4.2에서 확인).

```bash
git clone https://github.com/INONONO66/modu-ai.git
cd modu-ai
bun install
bun run check   # oxlint + oxfmt + tsc + bun test
```

질문하기 (답변이 토큰 단위로 바로 출력되고, 끝에 출처와 추천 질문이 붙습니다):

```bash
bun run ask -- "여권 재발급에 필요한 서류는?"
bun run ask -- --to 화성 "시청 민원실 운영시간"
bun run ask -- --model gpt-6-sol "청년 월세 지원 조건"
```

기관과 모델 찾기:

```bash
bun run institutions -- 경기   # 이름 일부, 슬러그(hscity), 호스트(hscity.han.kr) 모두 가능
bun run models                 # 모델별 제공 기관 수
```

`--to`는 슬러그나 호스트가 정확히 맞으면 그 기관 하나만, 아니면 이름에 검색어가 들어간 기관
전체를 후보로 삼습니다. `--to 경기`는 경기도·경기도의회 등 일치하는 기관들 사이에서 라우팅합니다.

## OpenAI 호환 API

```bash
bun run serve   # 기본 http://127.0.0.1:8787, MODU_AI_HOST / MODU_AI_PORT / PORT로 변경
```

| 경로                        | 설명                                       |
| --------------------------- | ------------------------------------------ |
| `GET /health`               | 상태 확인                                  |
| `GET /v1/models`            | `aipro/<모델>` 목록과 모델별 제공 기관 수  |
| `GET /v1/institutions?q=`   | 연결된 기관 목록 (`q`로 이름 검색)         |
| `POST /v1/chat/completions` | 채팅 완료, `stream: true`면 실시간 SSE     |

```bash
curl http://127.0.0.1:8787/v1/chat/completions \
  -H 'content-type: application/json' \
  -d '{
    "model": "auto",
    "institution": "부천",
    "stream": true,
    "stream_options": { "include_usage": true },
    "messages": [{ "role": "user", "content": "청년 지원 정책 알려줘" }]
  }'
```

OpenAI 형식에 더해 다음을 지원합니다.

- 요청의 `institution`: `--to`와 같은 규칙으로 기관 범위를 좁힙니다.
- `system`·`developer` 메시지는 기관 검색의 답변 지시문으로 전달됩니다. 지시를 얼마나 따르는지는
  기관과 모델마다 다릅니다.
- `content`는 문자열 또는 `{ "type": "text" }` 파트 배열을 받습니다. 도구 호출과 이미지는 지원하지
  않습니다.
- 응답의 `search_results`(출처 제목·URL)와 `related_questions`(추천 질문). 스트리밍에서는
  `finish_reason: "stop"` 청크에 실립니다.
- 응답의 `model`은 실제로 쓰인 모델입니다. `auto`로 요청하면 그 기관의 기본 모델이 들어갑니다.
- 헤더 `x-modu-ai-provider`, `x-modu-ai-institution`, `x-modu-ai-attempts`로 실제 경로를 알 수
  있습니다.

오류는 OpenAI 오류 객체로 돌아옵니다: 잘못된 요청 `400`, `model_not_found`·`target_not_found`
`404`, 모든 후보 실패 `503`, 클라이언트 취소 `499`.

## 내부 구조

```text
요청 ─▶ LlmRouter ─▶ AiproProvider ─▶ ModelCatalog (모델 → 후보 기관)
        모델 해석      프롬프트 변환    └▶ Balancer (순서·재시도·쿨다운)
                                            └▶ 기관 설정 + 검색 SSE ─▶ 토큰 청크
```

| 경로                       | 역할                                                                 |
| -------------------------- | -------------------------------------------------------------------- |
| `src/core/router.ts`       | `provider/model` 경로·별칭 해석, 스트림 수집                         |
| `src/core/balancer.ts`     | round-robin/fill-first, 재시도, 장애 전환, 엔드포인트 쿨다운         |
| `src/core/ttl-cache.ts`    | TTL·실패 캐시와 동시 요청 병합                                       |
| `src/core/types.ts`        | 프로바이더 계약 `LlmProvider`, 메시지·청크·스트림 타입               |
| `src/aipro/provider.ts`    | AIPRO 프로바이더: 후보 선정, 첫 토큰까지 열기, 방문자 ID             |
| `src/aipro/models.ts`      | 기관별 허용 모델 탐색 (`get_ai_model.php`)                           |
| `src/aipro/request.ts`     | 메시지 → 지시문·질의, 기관 설정 → 상류 검색 요청                     |
| `src/aipro/events.ts`      | 상류 SSE 이벤트 → 텍스트 델타·사용량·출처·추천 질문                  |
| `src/aipro/institutions.ts` | 기관 디렉터리와 이름 검색                                           |
| `src/openai.ts`            | OpenAI 호환 HTTP 변환                                                |
| `src/cli.ts`               | `ask`·`institutions`·`models`·`serve` 명령                           |

라우팅 규칙:

1. 모델 경로: `auto`·`default` → `aipro/auto`, `gpt-6-sol` → 기본 프로바이더, `aipro/gpt-6-sol` →
   명시한 프로바이더.
2. 후보 기관: 정확한 모델을 지정하면 그 모델을 허용한 기관만 남깁니다. `auto`는 범위 안의 모든
   기관이 후보이고, 각 기관의 기본 모델로 답합니다.
3. 순서: 모델·기관 범위별로 시작 기관을 돌리는 `round-robin`이 기본이고, `fill-first`도 쓸 수
   있습니다. 쿨다운 중인 기관은 뒤로 밀립니다.
4. 시도: 한 요청에서 최대 6개 기관을 시도합니다. 5xx·408·네트워크 오류는 같은 기관에서 지수
   백오프로 한 번 더 시도합니다. 그 밖의 4xx와 빈 답변은 곧바로 다음 기관으로 넘어갑니다.
5. 쿨다운: 429를 받은 기관은 `Retry-After`만큼(없으면 60초), 그 밖의 HTTP·네트워크 실패는 30초
   동안 뒤로 밀립니다. 빈 답변은 질문 탓일 수 있어 쿨다운하지 않습니다. 성공하면 바로 풀립니다.
6. 스트리밍: 첫 토큰이 나오기 전까지만 장애 전환합니다. 그래서 답변 없이 끝난 기관도 다음
   기관으로 넘어가고, 토큰이 흐르기 시작한 뒤의 오류는 SSE `error` 프레임으로 전달됩니다.
7. 캐시: 기관 설정 페이지와 모델 목록은 10분, 모델 조회 실패는 1분 기억합니다. 같은 기관을 동시에
   조회하면 요청 하나로 합칩니다.

## 라이브러리로 쓰기

```ts
import { createDefaultRouter } from './src/index.ts';

const router = createDefaultRouter({
  aipro: { balancer: { strategy: 'fill-first' } },
  aliases: { fast: 'aipro/qwen3.8-27b-fp8' },
});

const stream = await router.stream({
  model: 'auto',
  target: '서울',
  messages: [{ role: 'user', content: '따릉이 정기권 가격' }],
});
for await (const chunk of stream.chunks) {
  if (chunk.type === 'text') process.stdout.write(chunk.text);
  else console.log('\n출처:', chunk.sources);
}

const answer = await router.complete({ model: 'gpt-6-sol', messages: [{ role: 'user', content: '…' }] });
console.log(answer.text, answer.model, answer.target, answer.attempts);
```

다른 백엔드를 붙이려면 `LlmProvider`(`listModels`, `listTargets`, `stream`)를 구현해
`LlmRouter`의 `providers`에 추가합니다. 재시도와 쿨다운은 `Balancer`를 그대로 재사용할 수 있습니다.

## 운영 메모

- 첫 토큰까지 보통 6~16초 걸립니다. 기관이 먼저 자체 검색을 한 뒤에 답변을 생성하기 때문입니다.
- 기관별 허용 모델과 기본 모델은 수시로 바뀝니다. 고정 목록 대신 매번 기관 설정에서 확인합니다.
- 상류는 검색 결과를 바탕으로만 답합니다. 검색 소스를 모두 끄면 답변 없이 끝나므로, 검색 없는
  순수 LLM 호출은 할 수 없습니다.
- 특정 지역 정보는 `--to`·`institution`으로 기관을 고정하는 편이 정확합니다.
- `AIPRO_VISITOR_ID`를 설정하면 방문자 ID를 고정하고, 없으면 시도마다 새로 만듭니다. 방문자 ID
  회전은 기관의 사용자별 한도와 충돌할 수 있으니 대량 호출에는 쓰지 마세요. 취소한 요청도 상류에서는
  사용량으로 집계될 수 있습니다.
- TLS 검증은 유지합니다. 일부 `*.han.kr` 서버가 보내지 않는 Sectigo 중간 CA는
  `certs/sectigo-public-server-auth-ca-dv-r36.pem`으로 보완합니다.

구조는 [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI)의 모델 레지스트리, 프로바이더
선택, 쿨다운 전략을 이 대상에 맞게 작게 옮긴 것입니다.

## 기여하기

이슈와 풀 리퀘스트를 환영합니다. 가장 반가운 기여는 **기관 추가**입니다.

1. 기관 AI 검색이 `https://<기관>.han.kr/ai/search/api/` 요청에 싣는 `chat_bot_id`(UUID)를 확인합니다.
2. `src/aipro/institutions.ts`의 `institutions` 배열에 `{ host, name, botId }`를 추가합니다. `name`은
   사람들이 검색할 한글 기관명으로 씁니다.
3. `bun run ask -- --to <슬러그> "질문"`으로 실제 답변을 확인하고 `bun run check`를 통과시킵니다.

다른 검색 백엔드를 붙이는 방법은 [라이브러리로 쓰기](#라이브러리로-쓰기)를 참고하세요.

## 고지

- modu-ai는 정부나 각 기관이 만들거나 운영하지 않는 비공식 오픈소스 프로젝트이며, 어느 기관과도
  제휴하지 않았습니다.
- 답변은 각 기관의 AI 검색이 생성한 것이라 틀리거나 오래된 내용일 수 있습니다. 신청·기한·금액처럼
  중요한 내용은 출처와 기관 공식 안내로 다시 확인하세요.
- 각 기관 서비스의 이용 조건과 요청 한도를 지켜 주세요. 과도한 호출은 기관 서비스에 부담을 줍니다.
- **면책**: 이 프로젝트는 있는 그대로(AS IS) 제공되며 어떠한 보증도 하지 않습니다. 이 프로젝트를
  사용하거나 사용하지 못해 생기는 모든 결과(직접·간접 손해, 법적 분쟁, 기관 서비스 이용 제한
  등)에 대해 작성자는 일체의 책임을 지지 않으며, 그 책임은 전적으로 사용자에게 있습니다.
- **게시 중단 요청**: 기관이나 권리자 등의 요청으로 이 저장소를 내려야 한다면
  [GitHub 이슈](https://github.com/INONONO66/modu-ai/issues) 또는 이메일(inonono66@gmail.com)로
  연락해 주세요. 확인 후 조치하겠습니다.
