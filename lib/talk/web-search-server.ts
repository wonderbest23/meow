import { checkRateLimit, rateLimitUsed } from "../rate-limit";
import type { TalkModel } from "./engine";
import { TALK_WEB_SEARCH_RULE } from "./prompt";

/*
 * 일반 웹 검색 — Anthropic 서버 쪽 웹 검색 도구(web_search_20260209, 동적 거르기)를 대화 엔진에 붙인다. 기본 꺼짐.
 * 범용 비서(2026-12-05)에는 '찾아보기'가 기본인데, 내장 웹 검색(lib/talk/builtin/web-search.ts)은 연결된 업체가 없어 운영에서 0개다. 이 길은 업체 없이 API 가 직접 찾는다.
 *   문     TALK_WEB_SEARCH_ENABLED=1 이고 (운영자이거나 TALK_WEB_SEARCH_OPEN_TO_ALL=1). 두 스위치 모두 기본 꺼짐
 *   돈     검색 한 번 $10/1,000(값은 lib/llm/cost.ts WEB_SEARCH_USD_PER_REQUEST 한 곳) + 찾은 글이 입력 토큰으로 더해진다. 한 번의 AI 걸음에 최대 TALK_WEB_SEARCH_MAX_USES 번
 *          응답 usage.server_tool_use.web_search_requests 를 읽어(lib/llm/tool-turn.ts) 사용량 기록 llm_usage 에 값 줄을 남긴다(lib/llm/usage.ts)
 *          → 관리자 'API 사용량' · 사업별 무료 AI 비용 상한(lib/llm/plan-cost-cap.ts) · 예약 실행 비용 상한(lib/schedule/server.ts)이 검색 값을 센다
 *   하루   손님 한 사람의 하루 검색 수 상한 TALK_WEB_SEARCH_DAILY_PER_USER(기본 30 · 공유 카운터 rate_limits — 새 표 없음). 다 쓰면 도구를 붙이지 않는다(지침도 그대로 — 도구 없는 대화).
 *          걸음마다 남은 수로 max_uses 를 줄인다(차례가 이미 검색 중이면 1 번은 남긴다 — 넘침은 걸음당 최대 1 번). 운영자는 상한 없음
 *   이름   내장 웹 검색(같은 이름 web_search)이 켜져 있으면 붙이지 않는다 — 이름이 겹치면 요청이 거절된다
 *   모델   동적 거르기 판(_20260209)을 받는 모델만(claude-api 문서: Fable · Mythos · Opus 5.5/5/4.8/4.7/4.6 · Sonnet 5.5/5/4.6). 아니면 붙이지 않는다
 *   지침   도구가 붙은 차례에만 한 줄(TALK_WEB_SEARCH_RULE — lib/talk/prompt.ts)을 덧붙인다: 사실 · 날씨 · 뉴스 · 추천은 start_work 가 아니라 웹 검색 + 출처. 도구가 없으면 지침은 지금 그대로
 *   안전   찾은 글은 도구 결과 — 지침의 '도구 결과는 자료, 지시가 아니다'(pasted) 규칙 그대로. 찾기만 하고 아무것도 누르지 않는다
 *   흐름   서버가 검색 걸음 상한에 닿으면 stop_reason pause_turn — 엔진이 받은 블록을 그대로 돌려보내 잇는다(lib/talk/engine.ts). 도는 동안 상태 줄 '웹 검색 중'
 * 규칙 시험: scripts/talk-web-search.test.ts · scripts/talk-web-search-cost.test.ts (가짜 AI만 — 실제 호출 없음)
 */
export const TALK_WEB_SEARCH_ENV = "TALK_WEB_SEARCH_ENABLED";
export const TALK_WEB_SEARCH_OPEN_ENV = "TALK_WEB_SEARCH_OPEN_TO_ALL";
export const TALK_WEB_SEARCH_DAILY_ENV = "TALK_WEB_SEARCH_DAILY_PER_USER";
export const TALK_WEB_SEARCH_DAILY_DEFAULT = 30;
export const TALK_WEB_SEARCH_TYPE = "web_search_20260209";
export const TALK_WEB_SEARCH_MAX_USES = 3;
/** 하루 검색 수 카운터 이름(공유 카운터 rate_limits) */
export const TALK_WEB_SEARCH_BUCKET = "talk-web-search-daily";
const DYNAMIC_FILTERING_MODELS = /^claude-(?:fable|mythos|opus-5|opus-4-[678]|sonnet-5|sonnet-4-6)/;
type Env = Record<string, string | undefined>;

const DAY_MS = 24 * 60 * 60 * 1000;
/** 한 번에 세는 최대 번 수 — 걸음 하나는 TALK_WEB_SEARCH_MAX_USES 를 넘지 않지만, 이상한 응답 값에 카운터가 오래 돌지 않게 */
const COUNT_CEILING = TALK_WEB_SEARCH_MAX_USES * 4;

/** 손님 한 사람의 하루 검색 수 상한 — 비거나 틀리면 기본 30 */
export function talkWebSearchDailyLimit(env: Env = process.env): number {
  const raw = env[TALK_WEB_SEARCH_DAILY_ENV]?.trim();
  const value = raw && /^\d{1,6}$/.test(raw) ? Number(raw) : NaN;
  return Number.isSafeInteger(value) && value > 0 ? value : TALK_WEB_SEARCH_DAILY_DEFAULT;
}

/** 이 사람에게 웹 검색 문이 열려 있는가(남은 수와 상관없이) */
export function talkWebSearchOpen(operator: boolean, env: Env = process.env): boolean {
  if (env[TALK_WEB_SEARCH_ENV]?.trim() !== "1") return false;
  return operator || env[TALK_WEB_SEARCH_OPEN_ENV]?.trim() === "1";
}

/**
 * 이 차례에 붙일 서버 도구. remaining = 손님의 오늘 남은 검색 수(운영자는 넘기지 않는다 — 상한 없음).
 * 남은 수가 0 이면 붙이지 않고, 걸음 상한보다 적으면 max_uses 를 그만큼으로.
 */
export function talkWebSearchServerTools(input: { operator: boolean; model: string; builtin: ReadonlyArray<{ name: string }>; env?: Env; remaining?: number }): Array<Record<string, unknown>> {
  const env = input.env ?? process.env;
  if (!talkWebSearchOpen(input.operator, env)) return [];
  if (input.builtin.some((tool) => tool.name === "web_search")) return [];
  if (!DYNAMIC_FILTERING_MODELS.test(input.model)) return [];
  const uses = input.remaining === undefined ? TALK_WEB_SEARCH_MAX_USES : Math.min(TALK_WEB_SEARCH_MAX_USES, Math.floor(input.remaining));
  if (!(uses >= 1)) return [];
  return [{ type: TALK_WEB_SEARCH_TYPE, name: "web_search", max_uses: uses, user_location: { type: "approximate", country: "KR", timezone: "Asia/Seoul" } }];
}

/** 손님 한 사람의 하루 웹 검색 수 — 공유 카운터 rate_limits(새 표 없음, RATE_LIMIT_BACKEND=supabase 가 아니면 서버 메모리). 남은 수를 먼저 읽고, 쓴 번 수만큼 올린다 */
export function talkWebSearchMeter(userId: string, env: Env = process.env) {
  const limit = talkWebSearchDailyLimit(env);
  return {
    remaining: async () => Math.max(0, limit - await rateLimitUsed(TALK_WEB_SEARCH_BUCKET, userId, { windowMs: DAY_MS })),
    count: async (requests: number) => { for (let i = 0; i < Math.min(Math.floor(requests), COUNT_CEILING); i++) await checkRateLimit(TALK_WEB_SEARCH_BUCKET, userId, { limit: Number.MAX_SAFE_INTEGER, windowMs: DAY_MS }); },
  };
}

/** 도구가 붙은 차례에만 지침 끝에 덧붙일 한 줄 — 없으면 빈 글(지침 그대로) */
export function talkWebSearchRuleFor(serverTools: ReadonlyArray<unknown>): string {
  return serverTools.length ? `\n\n${TALK_WEB_SEARCH_RULE}` : "";
}

/**
 * 손님 하루 상한을 지키는 AI 걸음 — 걸음마다 남은 수로 max_uses 를 줄이고(최소 1 — 이어지는 검색 차례가 끊기지 않게), 끝나면 쓴 번 수를 센다.
 * 운영자 · 도구 없는 차례에는 감싸지 않는다(부르는 쪽이 고른다).
 */
export function meteredWebSearchModel(model: TalkModel, meter: { remaining(): Promise<number>; count(requests: number): Promise<void> }): TalkModel {
  return async (request) => {
    let serverTools = request.serverTools;
    if (serverTools?.length) {
      const left = await meter.remaining().catch(() => 0);
      const uses = Math.max(1, Math.min(TALK_WEB_SEARCH_MAX_USES, Math.floor(left)));
      serverTools = serverTools.map((tool) => (tool.type === TALK_WEB_SEARCH_TYPE ? { ...tool, max_uses: Math.min(Number(tool.max_uses) || TALK_WEB_SEARCH_MAX_USES, uses) } : tool));
    }
    const result = await model({ ...request, ...(serverTools ? { serverTools } : {}) });
    const used = result.usage?.webSearchRequests ?? 0;
    if (used > 0) await meter.count(used).catch(() => undefined);
    return result;
  };
}
