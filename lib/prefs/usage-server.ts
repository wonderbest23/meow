import { getServerSupabase } from "../persistence";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { accountLimit } from "../account-limits";
import { talkDailyLimitMeter } from "../talk/daily-limit-server";
import { TALK_USAGE_BUCKET, usageWindow, type TalkUsage, type UsageReader } from "./usage";

/*
 * 오늘 사용량을 읽는 서버 쪽 길 — 내 설정(/plan/my)이 부른다.
 *   한도    accountLimit("talk-turns", 운영자인가) — 계정 한도 표(lib/account-limits.ts), 대화 문이 막는 값 그대로(운영자 TALK_DAILY_TURN_LIMIT · 손님 TALK_CUSTOMER_DAILY_TURNS). 모르면 손님 한도(작은 쪽)
 *   쓴 양   공유 카운터 표(rate_limits)에서 이 계정의 오늘 줄을 읽기만 한다(횟수를 올리지 않는다 · 표를 새로 만들지 않았다).
 *           공유 카운터가 꺼져 있으면(RATE_LIMIT_BACKEND 가 supabase 가 아님) 자율 채팅은 서버마다 따로 메모리로 세는데, 그 값은 밖에서 읽을 길이 없다 → null
 *   미리보기 합성 미리보기(이 Mac · DB 없음)에서만 보기 값을 돌려준다(화면 모양 확인용 · source 가 "preview"). 운영에서는 나오지 않는다
 */
export const counterUsageReader: UsageReader = async (userId, window) => {
  if (process.env.RATE_LIMIT_BACKEND?.trim() !== "supabase") return null;
  const supabase = getServerSupabase();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.from("rate_limits").select("count").eq("bucket", TALK_USAGE_BUCKET).eq("key", userId).eq("window_start", window.start.toISOString()).maybeSingle();
    if (error) return null;
    const count = (data as { count?: unknown } | null)?.count;
    // 끊긴 차례로 돌려준 수(lib/rate-limit.ts refundRateLimit — '<이름>:refund' 줄)는 쓴 양에서 뺀다
    const back = await supabase.from("rate_limits").select("count").eq("bucket", `${TALK_USAGE_BUCKET}:refund`).eq("key", userId).eq("window_start", window.start.toISOString()).maybeSingle();
    const refunds = (back.data as { count?: unknown } | null)?.count;
    return Math.max(0, (typeof count === "number" ? count : 0) - (!back.error && typeof refunds === "number" ? refunds : 0));
  } catch { return null; }
};

const PREVIEW_USED = 18;

export async function readTalkUsage(userId: string, options: { now?: Date; reader?: UsageReader; operator?: boolean } = {}): Promise<TalkUsage> {
  const now = options.now ?? new Date(), limit = accountLimit("talk-turns", options.operator === true), window = usageWindow(now);
  // 대화 하루 한도(TALK_DAILY_LIMIT_ENABLED)가 켜져 있으면 그 계량기에서 — 새벽 4시 창 · 같은 한도(lib/talk/daily-limit.ts). 못 읽으면 아래 기존 길
  const daily = options.reader ? null : talkDailyLimitMeter(options.operator === true);
  if (daily) { const usage = await daily.usage(userId); if (usage.used !== null) return usage; }
  if (!options.reader && syntheticPreviewEnabled()) return { limit, used: Math.min(PREVIEW_USED, limit), resetAt: window.resetAt, source: "preview", period: "day" };
  const used = await (options.reader ?? counterUsageReader)(userId, window).catch(() => null);
  return used === null ? { limit, used: null, resetAt: null, source: "none", period: "day" } : { limit, used, resetAt: window.resetAt, source: "counter", period: "day" };
}
