import { describe, expect, test } from 'bun:test';
import { AiproProtocolError } from '../src/errors.ts';
import { countSetting, isOn, parseInstanceConfig } from '../src/page-config.ts';
import { botId } from '../src/types.ts';

const page = `<!doctype html>
<script>
  const mb_name = '방문자';
  const db_name = "bucheon";
  const chat_bot_id = "77074af9-5ede-4f12-8581-8f1390ca47c2";
</script>
<script>
  window.moduleConfig =  {
    "search_crowd_option": "기획조정실, 행정안전국",
    "search_field_option": "복지, 문화",
    "search_default_model": "qwen3.8-27b-fp8",
    "search_text": "on",
    "search_menu": "off",
    "search_text_count": "5"
  }
</script>`;

describe('parseInstanceConfig', () => {
  test('페이지의 DB명·봇 ID·검색 설정을 읽는다', () => {
    const config = parseInstanceConfig(page);

    expect(config.dbName).toBe('bucheon');
    expect(config.botId).toBe(botId('77074af9-5ede-4f12-8581-8f1390ca47c2'));
    expect(config.settings['search_default_model']).toBe('qwen3.8-27b-fp8');
  });

  test('설정 블록이 없으면 프로토콜 오류를 던진다', () => {
    expect(() => parseInstanceConfig('<html>설정 없음</html>')).toThrow(AiproProtocolError);
  });
});

describe('설정 접근자', () => {
  test('on/off 값을 불리언으로 바꾼다', () => {
    const config = parseInstanceConfig(page);

    expect(isOn(config, 'search_text')).toBe(true);
    expect(isOn(config, 'search_menu')).toBe(false);
  });

  test('숫자 설정을 읽고 없으면 대체값을 쓴다', () => {
    const config = parseInstanceConfig(page);

    expect(countSetting(config, 'search_text_count', 5)).toBe(5);
    expect(countSetting(config, 'search_board_count', 7)).toBe(7);
  });
});
