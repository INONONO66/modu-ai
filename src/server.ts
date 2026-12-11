import { z } from 'zod';
import { createDefaultRouter } from './default-router.ts';
import { createOpenAiHandler } from './openai.ts';

const serverConfigSchema = z.object({
  hostname: z.string().min(1),
  port: z.coerce.number().int().min(0).max(65_535),
});

const config = serverConfigSchema.parse({
  hostname: process.env['MODU_AI_HOST'] ?? '127.0.0.1',
  port: process.env['MODU_AI_PORT'] ?? process.env['PORT'] ?? 8787,
});
const router = createDefaultRouter();
const server = Bun.serve({
  hostname: config.hostname,
  port: config.port,
  idleTimeout: 120,
  fetch: createOpenAiHandler(router),
});

console.error(`modu-ai OpenAI API: ${server.url}`);
