import ky from 'ky';
import { AiproHttpError, AiproProtocolError } from './errors.ts';
import {
  countSetting,
  isOn,
  parseInstanceConfig,
  textSetting,
  type InstanceConfig,
} from './page-config.ts';
import { parseSse, readAnswer } from './sse.ts';
import { secureFetch } from './tls.ts';
import type { AskInput, AskResult, Institution, StreamEvent } from './types.ts';

const SEARCH_URL = 'https://api-aipro.chatbaram.com/v1/aisearch/aisearch/search';

const BASE_INSTRUCTION =
  '사용자 질문에 친절하게 답변하는 Ai 챗봇입니다. 답변은 마크다운 형식으로 작성해주세요. 긴 답변은 구조화 하여 답변합니다.';

const http = ky.create({
  fetch: secureFetch,
  retry: 0,
  timeout: 240_000,
  throwHttpErrors: false,
});

const configCache = new Map<string, InstanceConfig>();

export const pageUrl = (institution: Institution): string =>
  `https://${institution.host}/ai/search/api/user_search.php?chat_bot_id=${institution.botId}&query=`;

export const loadInstanceConfig = async (institution: Institution): Promise<InstanceConfig> => {
  const cacheKey = `${institution.host}|${institution.botId}`;
  const cached = configCache.get(cacheKey);
  if (cached) return cached;

  const response = await http.get(pageUrl(institution), {
    timeout: 30_000,
    headers: { 'user-agent': 'Mozilla/5.0', referer: `https://${institution.host}/` },
  });
  if (!response.ok) {
    throw new AiproHttpError(response.status, await response.text());
  }

  const config = parseInstanceConfig(await response.text());
  configCache.set(cacheKey, config);
  return config;
};

type ClientOptions = {
  readonly institution: Institution;
  readonly visitorId: string;
};

const flag = (config: InstanceConfig, key: string): string => (isOn(config, key) ? 'Y' : 'N');

const listSetting = (config: InstanceConfig, key: string): readonly string[] =>
  textSetting(config, key)
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');

const answerGuide = (config: InstanceConfig): string => {
  const guidelines = textSetting(config, 'search_reply_guidelines');
  if (guidelines === 'long') return 'L';
  if (guidelines === 'short') return 'M';
  return 'S';
};

const finished = (event: StreamEvent): boolean => {
  if (typeof event.data !== 'object' || event.data === null) return false;
  return Object.entries(event.data).some(([key, value]) => key === 'done' && value === true);
};

export class AiproClient {
  readonly #institution: Institution;
  readonly #visitorId: string;

  constructor(options: ClientOptions) {
    this.#institution = options.institution;
    this.#visitorId = options.visitorId;
  }

  async *stream(input: AskInput): AsyncGenerator<StreamEvent> {
    const query = input.query.trim();
    if (query === '') throw new AiproProtocolError('질문은 비어 있을 수 없습니다.');

    const config = await loadInstanceConfig(this.#institution);
    const response = await http.post(SEARCH_URL, {
      timeout: 60_000,
      json: this.#requestBody(config, query, input.model),
      headers: {
        accept: 'text/event-stream',
        origin: `https://${this.#institution.host}`,
        referer: `https://${this.#institution.host}/`,
      },
      ...(input.signal ? { signal: input.signal } : {}),
    });

    if (!response.ok) {
      throw new AiproHttpError(response.status, await response.text());
    }
    if (!response.body) {
      throw new AiproProtocolError('AI 검색 서버가 빈 응답 스트림을 반환했습니다.');
    }

    for await (const event of parseSse(response.body)) {
      yield event;
      if (finished(event)) return;
    }
  }

  async ask(input: AskInput): Promise<AskResult> {
    const events: StreamEvent[] = [];
    for await (const event of this.stream(input)) events.push(event);
    const answer = readAnswer(events);
    if (answer.text === '') {
      throw new AiproProtocolError('AI 검색 응답에 답변이 없습니다.');
    }
    return { ...answer, events };
  }

  #requestBody(
    config: InstanceConfig,
    query: string,
    selectedModel: AskInput['model'],
  ): Record<string, unknown> {
    return {
      job_id: crypto.randomUUID(),
      chat_bot_id: this.#institution.botId,
      action: 'search',
      db_name: config.dbName,
      mb_id: this.#visitorId,
      mb_name: '방문자',
      model_name: selectedModel ?? textSetting(config, 'search_default_model'),
      query,
      user_inst: BASE_INSTRUCTION,
      excluded_priority_keywords: '',
      search_in_results: false,
      search_crowd_option: isOn(config, 'search_crowd_enabled')
        ? listSetting(config, 'search_crowd_option')
        : [],
      search_field_option: isOn(config, 'search_field_enabled')
        ? listSetting(config, 'search_field_option')
        : [],
      search_local_option: isOn(config, 'search_local_enabled')
        ? listSetting(config, 'search_local_option')
        : [],
      answer_Use: flag(config, 'search_answer_summary'),
      rag_Use: flag(config, 'search_homepage'),
      board_Use: flag(config, 'search_board'),
      menu_Use: flag(config, 'search_menu'),
      work_Use: flag(config, 'search_work'),
      web_Use: flag(config, 'search_web'),
      news_Use: flag(config, 'search_news'),
      public_Use: flag(config, 'search_public'),
      law_Use: flag(config, 'search_law'),
      patent_Use: flag(config, 'search_patent'),
      recom_Use: flag(config, 'search_policy'),
      wiki_Use: flag(config, 'search_wiki'),
      form_Use: flag(config, 'search_form'),
      file_Use: flag(config, 'search_file'),
      image_Use: flag(config, 'search_image'),
      photo_Use: flag(config, 'search_photo'),
      video_Use: flag(config, 'search_video'),
      suggest_Use: flag(config, 'search_suggested_questions'),
      answer_guide: answerGuide(config),
      highlight: textSetting(config, 'search_highlight') === 'Y' ? 'Y' : 'N',
      harmful_Use: textSetting(config, 'harmful_content_filter') === 'Y' ? 'Y' : 'N',
      suggest_count: countSetting(config, 'search_suggested_questions_count', 3),
      search_engines: textSetting(config, 'search_engines') || 'CTBP',
      text_Use: flag(config, 'search_text'),
      text_count: countSetting(config, 'search_text_count', 5),
      homepage_count: countSetting(config, 'search_homepage_count', 5),
      board_count: countSetting(config, 'search_board_count', 5),
      menu_count: countSetting(config, 'search_menu_count', 5),
      work_count: countSetting(config, 'search_work_count', 5),
      web_count: countSetting(config, 'search_web_count', 5),
      news_count: countSetting(config, 'search_news_count', 5),
      public_count: countSetting(config, 'search_public_count', 3),
      law_count: countSetting(config, 'search_law_count', 5),
      patent_count: countSetting(config, 'search_patent_count', 5),
      recom_count: countSetting(config, 'search_policy_count', 10),
      wiki_count: countSetting(config, 'search_wiki_count', 5),
      file_count: countSetting(config, 'search_file_count', 5),
      form_count: countSetting(config, 'search_form_count', 5),
      image_count: countSetting(config, 'search_image_count', 5),
      photo_count: countSetting(config, 'search_photo_count', 5),
      search_photo_image_type: textSetting(config, 'search_photo_image_type') || 'default',
      video_count: countSetting(config, 'search_video_count', 5),
      public_image_Use: flag(config, 'search_public_image'),
      public_video_Use: flag(config, 'search_public_video'),
      public_file_Use: flag(config, 'search_public_file'),
      search_sort: isOn(config, 'search_orderby_enabled') ? 'recent' : '',
      search_targets: isOn(config, 'search_target_enabled')
        ? { title: true, summary: true, keyword: true, content: true }
        : {},
      search_period: 'all',
      search_start_date: '',
      search_end_date: '',
    };
  }
}
