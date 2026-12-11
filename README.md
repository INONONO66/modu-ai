# modu-ai

지자체·공공기관의 AI 검색 인스턴스를 하나의 LLM 게이트웨이로 묶는 Bun/TypeScript
클라이언트입니다. 기관을 지정하지 않으면 사용 가능한 기관을 순환하고, 모델을 지정하면
그 모델을 실제로 허용한 기관만 골라 요청합니다.

구조는
[CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI)의 모델 레지스트리와
프로바이더 선택, 라운드로빈 전략을 현재 대상에 맞게 작게 적용했습니다.

## 설치와 검사

```bash
bun install
bun run check
```

TLS 인증서 검증은 유지합니다. 일부 `*.han.kr` 서버가 전송하지 않는 Sectigo 중간 CA는
`certs/sectigo-public-server-auth-ca-dv-r36.pem`에서 보완합니다.

## CLI

기관과 모델을 모두 자동 선택:

```bash
bun run ask -- "여권 발급 절차를 알려줘"
```

모델 선택:

```bash
bun run ask -- --model gpt-6-sol "질문"
bun run ask -- --model aipro/gpt-6-sol "질문"
```

기관과 모델을 함께 고정:

```bash
bun run ask -- --to hscity --model gpt-6-sol "화성시청 청사 주소"
```

사용 가능한 모델과 해당 모델을 허용한 기관 수 확인:

```bash
bun run models
```

`AIPRO_VISITOR_ID`를 설정하면 같은 방문자 ID를 유지합니다. 설정하지 않으면 요청마다
새 ID를 만듭니다.

## OpenAI 호환 API

```bash
bun run serve
```

기본 주소는 `http://127.0.0.1:8787`입니다. `MODU_AI_HOST`, `MODU_AI_PORT` 또는
`PORT`로 변경할 수 있습니다.

```bash
curl http://127.0.0.1:8787/v1/models

curl http://127.0.0.1:8787/v1/chat/completions \
  -H 'content-type: application/json' \
  -d '{
    "model": "aipro/gpt-6-sol",
    "messages": [{"role": "user", "content": "여권 발급 절차를 알려줘"}]
  }'
```

기관 고정은 OpenAI 본문에 확장 필드 `institution`을 넣습니다.

```json
{
  "model": "aipro/gpt-6-sol",
  "institution": "hscity",
  "messages": [{ "role": "user", "content": "민원실 운영시간을 알려줘" }]
}
```

응답 헤더에서 실제 경로를 확인할 수 있습니다.

- `x-modu-ai-provider`: 선택된 프로바이더
- `x-modu-ai-institution`: 답변한 기관 호스트
- `x-modu-ai-attempts`: 성공 전까지의 총 시도 수

현재 HTTP 표면은 `GET /health`, `GET /v1/models`,
`POST /v1/chat/completions`입니다. `stream: true`는 OpenAI SSE 형식으로 반환하지만
기관 응답을 모두 받은 뒤 한 번에 내보냅니다. 문자열 메시지만 지원하며 도구 호출과
이미지 입력은 지원하지 않습니다.

## 모델 라우팅

모델 경로는 다음 순서로 해석합니다.

1. `auto` 또는 `default`: `aipro/auto`로 해석하고 각 기관의 AI 검색 기본 모델 사용
2. `gpt-6-sol` 같은 모델 ID: 기본 프로바이더인 `aipro`에서 검색
3. `aipro/gpt-6-sol`: 프로바이더와 모델을 모두 명시

정확한 모델을 지정하면 각 기관의
`/ai/search/api/get_ai_model.php` 설정을 읽어 지원 기관만 후보로 남깁니다. 설정은
프로세스 안에서 캐시하고, 최초 조회는 최대 8개 기관씩 병렬 처리합니다. 2026-12-11
조사에서는 카탈로그 64개 중 63개가 설정을 반환했고 모델 구성은 45종으로 달랐습니다.

기관 후보 안에서는 두 전략을 사용할 수 있습니다.

- `round-robin`(기본): 요청마다 시작 기관을 바꿈
- `fill-first`: 항상 첫 번째 정상 기관을 먼저 사용

한 기관에서는 기본 2회까지 지수 백오프로 재시도합니다. HTTP 5xx, 408, 네트워크 오류,
프로토콜 오류가 재시도 대상입니다. 4xx는 같은 기관에서 반복하지 않고 다음 기관으로
넘어갑니다.

## 라이브러리

```ts
import { createDefaultRouter } from './src/index.ts';

const router = createDefaultRouter();
const result = await router.complete({
  model: 'aipro/gpt-6-sol',
  messages: [{ role: 'user', content: '여권 발급 절차를 알려줘' }],
});

console.log(result.text);
console.log(result.model, result.target, result.attempts);
```

확장 지점은 다음과 같습니다.

- `LlmProvider`: 프로바이더의 모델 목록과 완료 요청 계약
- `LlmRouter`: 모델 별칭과 `provider/model` 경로 해석
- `AiproProvider`: 모델별 기관 후보 생성과 기관 라우터 연결
- `AiproModelCatalog`: 기관별 허용 모델 수집과 캐시
- `AiproRouter`: 기관 재시도, 순환, 방문자 ID 정책
- `createOpenAiHandler`: OpenAI 호환 HTTP 변환

## 실제 확인 범위

2026-12-11 실제 호출에서 다음을 확인했습니다.

- 화성시청에 `gpt-6-sol`을 지정한 질문이 1회 시도로 정상 답변
- 화성·안산·부천 AI 검색 응답 수신
- 기관 미지정 요청의 자동 기관 선택
- 존재하지 않는 첫 기관 이후 정상 기관으로 장애 전환
- 모델 설정 API 64개 기관 조회: 63개 정상, 1개 빈 모델 목록

기관별 검색 지연은 보통 12~16초였습니다. 모델 설정에 보이는 모델이 일시적으로
비활성화되거나 기관 쿼터가 소진될 수 있으므로, 실제 완료 요청의 재시도와 기관 전환은
계속 필요합니다.

특정 지역 정보는 자동 기관 선택보다 `--to` 또는 `institution` 고정이 안전합니다.
방문자 ID 회전은 기관의 사용자별 한도와 충돌할 수 있으므로 대량 호출에는 사용하지
마세요. 취소된 요청도 상류 서버에서는 사용량으로 집계될 수 있습니다.
