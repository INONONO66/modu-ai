import { z } from 'zod';
import { UpstreamProtocolError } from '../core/errors.ts';
import { BROWSER_USER_AGENT, fetchUpstream } from './http.ts';
import type { Institution } from './institutions.ts';

const instanceConfigSchema = z.object({
  dbName: z.string().min(1),
  settings: z.record(z.string(), z.unknown()),
});

export type InstanceConfig = z.infer<typeof instanceConfigSchema>;

export type ConfigLoader = (institution: Institution) => Promise<InstanceConfig>;

const objectAt = (html: string, from: number): string | undefined => {
  const start = html.indexOf('{', from);
  if (start === -1) return undefined;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < html.length; index += 1) {
    const char = html[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return html.slice(start, index + 1);
    }
  }
  return undefined;
};

const declaration = (html: string, name: string): string | undefined =>
  new RegExp(`const\\s+${name}\\s*=\\s*["']([^"']+)["']`).exec(html)?.[1];

export const parseInstanceConfig = (html: string): InstanceConfig => {
  const assignment = html.search(/window\.moduleConfig\s*=/);
  const settingsJson = assignment === -1 ? undefined : objectAt(html, assignment);
  const dbName = declaration(html, 'db_name');

  if (!settingsJson || !dbName) {
    throw new UpstreamProtocolError('기관 검색 페이지에서 설정을 찾지 못했습니다.');
  }

  const parsed = instanceConfigSchema.safeParse({ dbName, settings: JSON.parse(settingsJson) });
  if (!parsed.success) {
    throw new UpstreamProtocolError('기관 검색 페이지 설정 형식이 예상과 다릅니다.');
  }
  return parsed.data;
};

export const fetchInstanceConfig: ConfigLoader = async (institution) => {
  const url = new URL(`https://${institution.host}/ai/search/api/user_search.php`);
  url.searchParams.set('chat_bot_id', institution.botId);
  url.searchParams.set('query', '');

  const response = await fetchUpstream(url, {
    timeoutMs: 30_000,
    headers: { 'user-agent': BROWSER_USER_AGENT, referer: `https://${institution.host}/` },
  });
  return parseInstanceConfig(await response.text());
};

export const isOn = (config: InstanceConfig, key: string): boolean => config.settings[key] === 'on';

export const textSetting = (config: InstanceConfig, key: string): string => {
  const value = config.settings[key];
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string').join(',');
  return '';
};

export const countSetting = (config: InstanceConfig, key: string, fallback: number): number => {
  const parsed = Number.parseInt(textSetting(config, key), 10);
  return Number.isNaN(parsed) ? fallback : parsed;
};

export const listSetting = (config: InstanceConfig, key: string): readonly string[] =>
  textSetting(config, key)
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
