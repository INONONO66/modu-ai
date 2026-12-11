import { z } from 'zod';

const botIdSchema = z.string().uuid().brand<'BotId'>();
const modelIdSchema = z.string().min(1).brand<'ModelId'>();

export type BotId = z.infer<typeof botIdSchema>;
export type ModelId = z.infer<typeof modelIdSchema>;

export const botId = (value: string): BotId => botIdSchema.parse(value);
export const modelId = (value: string): ModelId => modelIdSchema.parse(value);

export const institutionSchema = z.object({
  host: z.string().regex(/^[a-z0-9.-]+\.han\.kr$/),
  name: z.string().min(1),
  botId: z.string().uuid().transform(botId),
});

export type Institution = z.infer<typeof institutionSchema>;

export type AskInput = {
  readonly query: string;
  readonly model?: ModelId;
  readonly signal?: AbortSignal;
};

export const streamEventSchema = z.object({
  event: z.string().min(1),
  data: z.unknown(),
});

export type StreamEvent = z.infer<typeof streamEventSchema>;

export type TokenUsage = {
  readonly input: number;
  readonly output: number;
};

export type AskResult = {
  readonly text: string;
  readonly suggestedQuestions: readonly string[];
  readonly tokens: TokenUsage | null;
  readonly events: readonly StreamEvent[];
};

export type RoutedAnswer = AskResult & {
  readonly institution: Institution;
  readonly attempts: number;
};

export type SearchFn = (institution: Institution, input: AskInput) => Promise<AskResult>;
