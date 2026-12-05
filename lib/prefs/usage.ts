import type { UsagePeriod } from "./usage-period";

/*
 * 오늘 사용량 — 자율 채팅의 하루 말 횟수(TALK_DAILY_TURN_LIMIT) 대비 얼마나 썼는지. 순수 모듈(읽는 길은 lib/prefs/usage-server.ts).
 *   한도   자율 채팅 설정(lib/talk/config.ts 의 talkDailyTurnLimit)을 그대로 읽는다
 *   쓴 양  자율 채팅이 세는 공유 카운터(rate_limits 표의 'talk-turn-daily' 줄)를 읽기만 한다. 읽지 못하면 null — 그때는 %를 지어내지 않고 한도만 말한다
 *   초기화 공유 카운터(bump_rate_limit)는 하루 창을 세계 표준시 0시에 끊는다 = 한국 시간 오전 9시
 *   기간 · 문구 화면에 보이는 줄(쓴 양 · 다 씀 · 다시 차는 때)은 기간 표 하나에서 나온다(lib/prefs/usage-period.ts — 한도 거절 문구와 같은 표)
 * 규칙 시험: scripts/prefs-autonomy.test.ts · scripts/usage-period.test.ts
 */
export const TALK_USAGE_BUCKET = "talk-turn-daily";
export const USAGE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** source: counter = 공유 카운터에서 읽은 실제 값 · preview = 합성 미리보기의 보기 값 · none = 읽지 못함. period 가 없으면 하루 */
export type TalkUsage = { limit: number; used: number | null; resetAt: Date | null; source: "counter" | "preview" | "none"; period?: UsagePeriod };
/** 쓴 양을 읽는 길 — 횟수를 올리지 않는다. 모르면 null */
export type UsageReader = (userId: string, window: { start: Date; resetAt: Date }) => Promise<number | null>;

/** 지금이 속한 하루 창 — 공유 카운터(supabase/migrations/0018_rate_limits.sql)와 같은 계산 */
export function usageWindow(now: Date, windowMs = USAGE_WINDOW_MS): { start: Date; resetAt: Date } {
  const start = now.getTime() - (now.getTime() % windowMs);
  return { start: new Date(start), resetAt: new Date(start + windowMs) };
}

export { resetLabel, usageSummary, type UsageSummary } from "./usage-period";
