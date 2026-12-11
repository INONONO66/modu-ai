export class AiproHttpError extends Error {
  readonly status: number;
  readonly responseBody: string;

  constructor(status: number, responseBody: string) {
    super(`AI 검색 서버가 HTTP ${status}로 응답했습니다.`);
    this.name = 'AiproHttpError';
    this.status = status;
    this.responseBody = responseBody;
  }
}

export class AiproProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiproProtocolError';
  }
}

export class AiproUnavailableError extends Error {
  readonly failures: readonly string[];

  constructor(failures: readonly string[]) {
    super(`모든 기관에서 응답을 받지 못했습니다. (${failures.length}회 시도)`);
    this.name = 'AiproUnavailableError';
    this.failures = failures;
  }
}

export class AiproModelUnavailableError extends Error {
  readonly model: string;
  readonly failures: readonly string[];

  constructor(model: string, failures: readonly string[]) {
    super(`요청한 모델을 제공하는 기관을 찾지 못했습니다: ${model}`);
    this.name = 'AiproModelUnavailableError';
    this.model = model;
    this.failures = failures;
  }
}

export class LlmRouteError extends Error {
  readonly model: string;

  constructor(model: string, message: string) {
    super(message);
    this.name = 'LlmRouteError';
    this.model = model;
  }
}
