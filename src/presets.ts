import { institutionSchema, type Institution } from './types.ts';

const rawPresets = {
  hscity: {
    id: 'hscity',
    name: '화성시',
    origin: 'https://www.hscity.go.kr',
    instanceUrl: 'https://hscity.han.kr',
    database: 'hscity',
    botId: 'bdf8e305-99e3-42fc-850b-eaf2a100edcc',
    defaultModel: 'qwen3.8-27b-fp8',
    instruction:
      '사용자 질문에 친절하게 답변하는 AI 챗봇입니다. 답변은 마크다운 형식으로 작성해주세요. 긴 답변은 구조화하여 답변합니다.',
    filters: {
      crowds: ['만세구청', '효행구청', '병점구청', '동탄구청'],
      fields: [
        '복지',
        '일자리.교육',
        '주택.부동산',
        '세금.경제',
        '보타닉가든공원.녹지',
        '교통.철도.도로',
        '환경.상하수도',
        '기업.투자',
        '법.제도',
        '농림축수산',
        '재난.재해',
        '산림휴양',
      ],
    },
  },
} as const;

export const institutions: Readonly<Record<string, Institution>> = Object.fromEntries(
  Object.entries(rawPresets).map(([key, value]) => [key, institutionSchema.parse(value)]),
);

export const getInstitution = (id: string): Institution | undefined => institutions[id];
