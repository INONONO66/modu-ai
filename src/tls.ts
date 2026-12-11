import { rootCertificates } from 'node:tls';

const intermediate = await Bun.file(
  new URL('../certs/sectigo-public-server-auth-ca-dv-r36.pem', import.meta.url),
).text();

const trustedRoots = [...rootCertificates, intermediate];

export const secureFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
  fetch(input, { ...init, tls: { ca: trustedRoots } });
