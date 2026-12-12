import { rootCertificates } from 'node:tls';
import { UpstreamHttpError } from '../core/errors.ts';

const sectigoIntermediate = await Bun.file(
  new URL('../../certs/sectigo-public-server-auth-ca-dv-r36.pem', import.meta.url),
).text();

const trustedCa = [...rootCertificates, sectigoIntermediate];

export const BROWSER_USER_AGENT = 'Mozilla/5.0';

export type UpstreamInit = Omit<RequestInit, 'signal'> & {
  readonly timeoutMs: number;
  readonly signal?: AbortSignal | undefined;
};

const retryAfterMs = (response: Response): number | null => {
  const header = response.headers.get('retry-after')?.trim();
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1_000);
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
};

export const fetchUpstream = async (
  url: string | URL,
  { timeoutMs, signal, ...init }: UpstreamInit,
): Promise<Response> => {
  const deadline = AbortSignal.timeout(timeoutMs);
  const response = await fetch(url, {
    ...init,
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    tls: { ca: trustedCa },
  });
  if (!response.ok) {
    throw new UpstreamHttpError(response.status, await response.text(), retryAfterMs(response));
  }
  return response;
};
