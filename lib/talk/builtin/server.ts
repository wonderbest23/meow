import { syntheticPreviewEnabled } from "../../synthetic-preview";
import { TALK_TOOLS, type TalkTool } from "../tools";
import { TALK_BUILTIN_TOOLS_ENV } from "./config";
import { FAKE_BUILTIN_PROVIDER } from "./fake";
import type { BuiltinProvider } from "./provider";
import { builtinTools } from "./tools";
import { webSearchTool } from "./web-search";

/*
 * 내장 도구의 문 — /api/talk 가 차례마다 부른다. 운영자 + TALK_BUILTIN_TOOLS_ENABLED="1" + 연결된 업체가 있을 때만 도구가 생긴다.
 * 업체: 실제 업체는 아직 없다 → 운영에서는 언제나 0개. 합성 미리보기(이 Mac)에서만 가짜 업체.
 * 0개면 도구 표 · 지침이 예전과 글자 하나까지 같다(talkToolsWith 가 같은 표를 그대로 돌려준다).
 * 규칙 시험: scripts/talk-builtin-tools.test.ts 2 · 5
 */
type Env = Record<string, string | undefined>;

export function defaultBuiltinProvider(env: Env): BuiltinProvider | null {
  return syntheticPreviewEnabled(env) ? FAKE_BUILTIN_PROVIDER : null;
}

export function talkBuiltinTools(input: { operator: boolean; env?: Env; provider?: BuiltinProvider | null }): TalkTool[] {
  const env = input.env ?? process.env;
  if (!input.operator || env[TALK_BUILTIN_TOOLS_ENV]?.trim() !== "1") return [];
  const provider = input.provider !== undefined ? input.provider : defaultBuiltinProvider(env);
  // 웹 검색은 참고 앱 상태 줄 '웹 검색 중'을 내는 도구(lib/talk/builtin/web-search.ts)
  return provider ? [...builtinTools(provider), webSearchTool(provider)] : [];
}

/** 이번 차례의 도구 표 — 새 도구가 없으면 같은 표(TALK_TOOLS) 그대로 */
export function talkToolsWith(builtin: readonly TalkTool[]): readonly TalkTool[] {
  return builtin.length ? [...TALK_TOOLS, ...builtin] : TALK_TOOLS;
}
