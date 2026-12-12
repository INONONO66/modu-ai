import { describe, expect, test } from 'bun:test';
import { selectInstitutions, type Institution } from '../../src/aipro/institutions.ts';

const directory: readonly Institution[] = [
  { host: 'gg.han.kr', name: '경기도', botId: '11111111-1111-4111-8111-111111111111' },
  { host: 'ggc.han.kr', name: '경기도의회', botId: '22222222-2222-4222-8222-222222222222' },
  { host: 'suseong.han.kr', name: '대구 수성구청', botId: '33333333-3333-4333-8333-333333333333' },
];

const hosts = (selector: string): readonly string[] =>
  selectInstitutions(selector, directory).map((institution) => institution.host);

describe('selectInstitutions', () => {
  test('호스트나 슬러그가 같으면 그 기관 하나만 고른다', () => {
    expect(hosts('gg')).toEqual(['gg.han.kr']);
    expect(hosts('ggc.han.kr')).toEqual(['ggc.han.kr']);
  });

  test('이름 일부로 찾으면 일치하는 기관을 모두 고르고 공백은 무시한다', () => {
    expect(hosts('경기도')).toEqual(['gg.han.kr', 'ggc.han.kr']);
    expect(hosts('대구수성')).toEqual(['suseong.han.kr']);
  });

  test('빈 선택자나 일치하지 않는 선택자는 아무 기관도 고르지 않는다', () => {
    expect(hosts('  ')).toEqual([]);
    expect(hosts('부산')).toEqual([]);
  });
});
