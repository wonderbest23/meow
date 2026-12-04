/*
 * 오늘 사용량 — 자율 채팅의 하루 말 횟수(TALK_DAILY_TURN_LIMIT) 대비 얼마나 썼는지. 순수 모듈(읽는 길은 lib/prefs/usage-server.ts).
 *   한도   자율 채팅 설정(lib/talk/config.ts 의 talkDailyTurnLimit)을 그대로 읽는다
 *   쓴 양  자율 채팅이 세는 공유 카운터(rate_limits 표의 'talk-turn-daily' 줄)를 읽기만 한다. 읽지 못하면 null — 그때는 %를 지어내지 않고 한도만 말한다
 *   초기화 공유 카운터(bump_rate_limit)는 하루 창을 세계 표준시 0시에 끊는다 = 한국 시간 오전 9시
 * 규칙 시험: scripts/prefs-autonomy.test.ts
 */
export const TALK_USAGE_BUCKET = "talk-turn-daily";
export const USAGE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** source: counter = 공유 카운터에서 읽은 실제 값 · preview = 합성 미리보기의 보기 값 · none = 읽지 못함 */
export type TalkUsage = { limit: number; used: number | null; resetAt: Date | null; source: "counter" | "preview" | "none" };
/** 쓴 양을 읽는 길 — 횟수를 올리지 않는다. 모르면 null */
export type UsageReader = (userId: string, window: { start: Date; resetAt: Date }) => Promise<number | null>;

/** 지금이 속한 하루 창 — 공유 카운터(supabase/migrations/0018_rate_limits.sql)와 같은 계산 */
export function usageWindow(now: Date, windowMs = USAGE_WINDOW_MS): { start: Date; resetAt: Date } {
  const start = now.getTime() - (now.getTime() % windowMs);
  return { start: new Date(start), resetAt: new Date(start + windowMs) };
}

const KST_MS = 9 * 60 * 60 * 1000;
const kst = (at: Date) => new Date(at.getTime() + KST_MS);
/** 초기화 시각을 한국 시간으로 — "오늘 오전 9시" · "내일 오전 9시" */
export function resetLabel(resetAt: Date, now: Date): string {
  const at = kst(resetAt), today = kst(now);
  const days = Math.round((Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()) - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / USAGE_WINDOW_MS);
  const hour = at.getUTCHours(), minute = at.getUTCMinutes();
  const clock = `${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}시${minute ? ` ${minute}분` : ""}`;
  return `${days <= 0 ? "오늘" : days === 1 ? "내일" : `${at.getUTCMonth() + 1}월 ${at.getUTCDate()}일`} ${clock}`;
}

/** 화면에 보일 두 줄 + 막대(%) — 쓴 양을 모르거나 한도가 0 이면 percent 는 null(막대를 그리지 않는다) */
export function usageSummary(usage: TalkUsage, now: Date): { percent: number | null; headline: string; detail: string } {
  if (usage.limit <= 0) return { percent: null, headline: "지금은 쓸 수 없어요", detail: "하루 한도가 0으로 맞춰져 있어요." };
  if (usage.used === null) return { percent: null, headline: `하루 ${usage.limit}마디까지 쓸 수 있어요`, detail: "오늘 쓴 양은 아직 여기서 볼 수 없어요." };
  const used = Math.min(Math.max(0, Math.floor(usage.used)), usage.limit);
  const percent = used === 0 ? 0 : Math.min(100, Math.max(1, Math.round((used / usage.limit) * 100)));
  const reset = usage.resetAt ? ` · ${resetLabel(usage.resetAt, now)}에 다시 채워져요` : "";
  return { percent, headline: `오늘 ${percent}% 썼어요`, detail: `하루 ${usage.limit}마디 가운데 ${used}마디${reset}` };
}
