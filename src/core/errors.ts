export class LlmRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmRequestError';
  }
}

export type RouteErrorCode = 'model_not_found' | 'target_not_found';

export class LlmRouteError extends Error {
  readonly code: RouteErrorCode;
  readonly failures: readonly string[];

  constructor(code: RouteErrorCode, message: string, failures: readonly string[] = []) {
    super(message);
    this.name = 'LlmRouteError';
    this.code = code;
    this.failures = failures;
  }
}

export class UpstreamHttpError extends Error {
  readonly status: number;
  readonly body: string;
  readonly retryAfterMs: number | null;

  constructor(status: number, body: string, retryAfterMs: number | null = null) {
    super(`상류 서버가 HTTP ${status}로 응답했습니다.`);
    this.name = 'UpstreamHttpError';
    this.status = status;
    this.body = body;
    this.retryAfterMs = retryAfterMs;
  }
}

export class UpstreamProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UpstreamProtocolError';
  }
}

export class UpstreamUnavailableError extends Error {
  readonly failures: readonly string[];

  constructor(failures: readonly string[]) {
    super(`응답할 수 있는 대상을 찾지 못했습니다. (${failures.length}회 시도)`);
    this.name = 'UpstreamUnavailableError';
    this.failures = failures;
  }
}

export const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
