import { describe, expect, test } from 'bun:test';
import { DEFAULT_INSTRUCTION, promptFrom, searchBody } from '../../src/aipro/request.ts';
import { LlmRequestError } from '../../src/core/errors.ts';

const institution = {
  host: 'bucheon.han.kr',
  name: '부천시청',
  botId: '77074af9-5ede-4f12-8581-8f1390ca47c2',
};

describe('promptFrom', () => {
  test('system·developer 메시지는 지시문으로, 대화는 질의로 옮긴다', () => {
    const prompt = promptFrom([
      { role: 'system', content: '영어로 답해' },
      { role: 'user', content: '첫 질문' },
      { role: 'assistant', content: '첫 답' },
      { role: 'developer', content: '짧게' },
      { role: 'user', content: '둘째 질문' },
    ]);

    expect(prompt).toEqual({
      instruction: '영어로 답해\n\n짧게',
      query: '[user]\n첫 질문\n\n[assistant]\n첫 답\n\n[user]\n둘째 질문',
    });
  });

  test('지시문이 없으면 기본 지시문을 쓰고 단일 질문은 그대로 보낸다', () => {
    expect(promptFrom([{ role: 'user', content: ' 질문 ' }])).toEqual({
      instruction: DEFAULT_INSTRUCTION,
      query: '질문',
    });
  });

  test('마지막 대화가 내용 있는 user 메시지가 아니면 요청 오류로 거부한다', () => {
    expect(() => promptFrom([{ role: 'system', content: '지시' }])).toThrow(LlmRequestError);
    expect(() =>
      promptFrom([
        { role: 'user', content: '질문' },
        { role: 'assistant', content: '답' },
      ]),
    ).toThrow(LlmRequestError);
  });
});

describe('searchBody', () => {
  test('기관 설정을 상류 검색 필드로 옮기고 강조 표시는 항상 끈다', () => {
    const body = searchBody({
      institution,
      config: {
        dbName: 'bucheon',
        settings: {
          search_homepage: 'on',
          search_homepage_count: '7',
          search_policy: 'off',
          search_highlight: 'Y',
          search_crowd_enabled: 'on',
          search_crowd_option: '기획조정실, 행정안전국',
          search_field_option: '복지',
        },
      },
      prompt: { instruction: '지시', query: '질문' },
      model: 'qwen3.8-27b-fp8',
      visitorId: 'visitor',
    });

    expect(body).toMatchObject({
      chat_bot_id: institution.botId,
      db_name: 'bucheon',
      mb_id: 'visitor',
      model_name: 'qwen3.8-27b-fp8',
      query: '질문',
      user_inst: '지시',
      rag_Use: 'Y',
      homepage_count: 7,
      recom_Use: 'N',
      recom_count: 10,
      highlight: 'N',
      search_crowd_option: ['기획조정실', '행정안전국'],
      search_field_option: [],
    });
  });
});
