import { LlmRequestError } from '../core/errors.ts';
import type { ChatMessage } from '../core/types.ts';
import type { Institution } from './institutions.ts';
import {
  countSetting,
  isOn,
  listSetting,
  textSetting,
  type InstanceConfig,
} from './page-config.ts';

export const DEFAULT_INSTRUCTION =
  '사용자 질문에 친절하게 답변하는 AI 챗봇입니다. 답변은 마크다운 형식으로 작성해주세요. 긴 답변은 구조화하여 답변합니다.';

export type Prompt = {
  readonly instruction: string;
  readonly query: string;
};

export const promptFrom = (messages: readonly ChatMessage[]): Prompt => {
  const instructions = messages
    .filter((message) => message.role === 'system' || message.role === 'developer')
    .map((message) => message.content.trim())
    .filter((content) => content !== '');
  const turns = messages.filter(
    (message) => message.role === 'user' || message.role === 'assistant',
  );
  const last = turns.at(-1);

  if (last?.role !== 'user' || last.content.trim() === '') {
    throw new LlmRequestError('마지막 대화 메시지는 내용이 있는 user 메시지여야 합니다.');
  }

  return {
    instruction: instructions.length > 0 ? instructions.join('\n\n') : DEFAULT_INSTRUCTION,
    query:
      turns.length === 1
        ? last.content.trim()
        : turns.map((message) => `[${message.role}]\n${message.content.trim()}`).join('\n\n'),
  };
};

type SearchSource = readonly [flag: string, setting: string, count?: readonly [string, number]];

const SEARCH_SOURCES: readonly SearchSource[] = [
  ['answer_Use', 'search_answer_summary'],
  ['text_Use', 'search_text', ['text_count', 5]],
  ['rag_Use', 'search_homepage', ['homepage_count', 5]],
  ['board_Use', 'search_board', ['board_count', 5]],
  ['menu_Use', 'search_menu', ['menu_count', 5]],
  ['work_Use', 'search_work', ['work_count', 5]],
  ['web_Use', 'search_web', ['web_count', 5]],
  ['news_Use', 'search_news', ['news_count', 5]],
  ['public_Use', 'search_public', ['public_count', 3]],
  ['law_Use', 'search_law', ['law_count', 5]],
  ['patent_Use', 'search_patent', ['patent_count', 5]],
  ['recom_Use', 'search_policy', ['recom_count', 10]],
  ['wiki_Use', 'search_wiki', ['wiki_count', 5]],
  ['form_Use', 'search_form', ['form_count', 5]],
  ['file_Use', 'search_file', ['file_count', 5]],
  ['image_Use', 'search_image', ['image_count', 5]],
  ['photo_Use', 'search_photo', ['photo_count', 5]],
  ['video_Use', 'search_video', ['video_count', 5]],
  ['suggest_Use', 'search_suggested_questions', ['suggest_count', 3]],
  ['public_image_Use', 'search_public_image'],
  ['public_video_Use', 'search_public_video'],
  ['public_file_Use', 'search_public_file'],
];

const sourceFields = (config: InstanceConfig): Record<string, string | number> => {
  const fields: Record<string, string | number> = {};
  for (const [flag, setting, count] of SEARCH_SOURCES) {
    fields[flag] = isOn(config, setting) ? 'Y' : 'N';
    if (count) fields[count[0]] = countSetting(config, `${setting}_count`, count[1]);
  }
  return fields;
};

const optionFilter = (config: InstanceConfig, name: string): readonly string[] =>
  isOn(config, `${name}_enabled`) ? listSetting(config, `${name}_option`) : [];

const answerGuide = (config: InstanceConfig): string => {
  switch (textSetting(config, 'search_reply_guidelines')) {
    case 'long':
      return 'L';
    case 'short':
      return 'M';
    default:
      return 'S';
  }
};

export const defaultModelOf = (config: InstanceConfig): string | null => {
  const model = textSetting(config, 'search_default_model').trim();
  return model === '' ? null : model;
};

export type SearchRequest = {
  readonly institution: Institution;
  readonly config: InstanceConfig;
  readonly prompt: Prompt;
  readonly model: string;
  readonly visitorId: string;
};

export const searchBody = ({
  institution,
  config,
  prompt,
  model,
  visitorId,
}: SearchRequest): Readonly<Record<string, unknown>> => ({
  job_id: crypto.randomUUID(),
  chat_bot_id: institution.botId,
  action: 'search',
  db_name: config.dbName,
  mb_id: visitorId,
  mb_name: '방문자',
  model_name: model,
  query: prompt.query,
  user_inst: prompt.instruction,
  excluded_priority_keywords: '',
  search_in_results: false,
  search_crowd_option: optionFilter(config, 'search_crowd'),
  search_field_option: optionFilter(config, 'search_field'),
  search_local_option: optionFilter(config, 'search_local'),
  ...sourceFields(config),
  answer_guide: answerGuide(config),
  // Highlighting wraps keywords in HTML spans inside the streamed tokens.
  highlight: 'N',
  harmful_Use: textSetting(config, 'harmful_content_filter') === 'Y' ? 'Y' : 'N',
  search_engines: textSetting(config, 'search_engines') || 'CTBP',
  search_photo_image_type: textSetting(config, 'search_photo_image_type') || 'default',
  search_sort: isOn(config, 'search_orderby_enabled') ? 'recent' : '',
  search_targets: isOn(config, 'search_target_enabled')
    ? { title: true, summary: true, keyword: true, content: true }
    : {},
  search_period: 'all',
  search_start_date: '',
  search_end_date: '',
});
