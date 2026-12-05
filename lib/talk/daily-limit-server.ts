import type { SupabaseClient } from "@supabase/supabase-js";
import { getServerSupabase } from "../persistence";
import { dailyLimitConfig, dailyLimitMeter, memoryDailyUsageStore, type DailyLimitMeter, type DailyUsageStore } from "./daily-limit";

/*
 * 대화 하루 한도 서버 연결 — 스위치 TALK_DAILY_LIMIT_ENABLED=1 일 때만 계량기를 돌려준다(아니면 null → 지금 하루 말 수 그대로).
 * 저장소: 운영 DB(표 talk_daily_usage · 함수 bump_talk_daily_usage · refund_talk_daily_usage — 마이그레이션 20261205000224_talk_daily_usage.sql)가 있으면 그것,
 *   DB 가 없는 미리보기 · 시험이면 프로세스 메모리 하나. 표 · 함수가 없거나 오류면 null 을 돌려 부르는 쪽이 지금 공유 카운터로 이어 간다.
 * 서비스 역할 클라이언트만 쓴다. 탈퇴 때 그 계정 줄은 lib/account-delete.ts 가 지운다.
 */
export class SupabaseDailyUsageStore implements DailyUsageStore {
  constructor(private readonly client: SupabaseClient) {}

  async bump(userId: string, windowStart: string, allowance: number) {
    const { data, error } = await this.client.rpc("bump_talk_daily_usage", { p_user_id: userId, p_window_start: windowStart, p_allowance: allowance });
    if (error || typeof data !== "number") return null;
    // 함수는 한도 안이면 올린 뒤 쓴 양, 넘었으면 -1 을 돌려준다
    return data < 0 ? { ok: false, used: allowance } : { ok: true, used: data };
  }

  async refund(userId: string, windowStart: string) {
    const { error } = await this.client.rpc("refund_talk_daily_usage", { p_user_id: userId, p_window_start: windowStart });
    return !error;
  }

  async used(userId: string, windowStart: string) {
    const { data, error } = await this.client.from("talk_daily_usage").select("turns, refunds").eq("user_id", userId).eq("window_start", windowStart).maybeSingle();
    if (error) return null;
    const row = data as { turns?: unknown; refunds?: unknown } | null;
    return row && typeof row.turns === "number" ? Math.max(0, row.turns - (typeof row.refunds === "number" ? row.refunds : 0)) : 0;
  }
}

const MEMORY_KEY = "__oneulstartTalkDailyUsage";
function store(): DailyUsageStore {
  const supabase = getServerSupabase();
  if (supabase) return new SupabaseDailyUsageStore(supabase);
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: DailyUsageStore };
  return (holder[MEMORY_KEY] ??= memoryDailyUsageStore());
}

/** allowance 를 넘기면 그 한도로(자율 채팅 문이 이미 고른 운영자 · 손님 한도), 아니면 운영자인가로 고른다 */
export function talkDailyLimitMeter(operator: boolean, options: { env?: Record<string, string | undefined>; allowance?: number } = {}): DailyLimitMeter | null {
  const config = dailyLimitConfig(operator, options.env ?? process.env);
  return config ? dailyLimitMeter(store(), options.allowance === undefined ? config : { ...config, allowance: options.allowance }) : null;
}
