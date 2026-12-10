import { accountLimit } from "../account-limits";
import { usageWindow, type TalkUsage } from "../prefs/usage";

/*
 * 대화 하루 한도 — 참고 앱처럼 '하루 한도 · 매일 새벽 4시에 다시 참 · 다 쓰면 띠 · 사용량은 %와 다시 차는 때'. 스위치 TALK_DAILY_LIMIT_ENABLED 기본 꺼짐.
 * 근거(저장소 밖 명세): 05 §2 L082 실측(사장님 기기 설정 화면 — 하루 한도를 %로 · 매일 새벽 4시 초기화) · 앱 코드 다 썼을 때 문구(t73) ·
 *   10 §2-7-1 실측 사용량 카드(별도 화면 없음, 설정 맨 위 카드) · 23 앱 코드 값(다 썼을 때 막힘 문구 + 제안 단추).
 *   한도 숫자(allowance)는 참고 앱 서버 값이라 앱 코드에 없다 → 우리 기존 하루 말 수 설정을 그대로 쓴다(한 곳에서):
 *     손님   TALK_CUSTOMER_DAILY_TURNS (기본 30마디 — 한 마디 원가 약 20원이면 하루 약 600원)
 *     운영자 TALK_DAILY_TURN_LIMIT     (기본 200마디)
 *   TALK_DAILY_LIMIT_RESET_HOUR  다시 차는 한국 시각 0~23(비움 = 4 — 참고 앱 실측)
 * 왜 새 표인가: 지금 공유 카운터(rate_limits · bump_rate_limit)는 창을 세계 표준시 0시(한국 오전 9시)에 자른다. 운영 DB 함수를 바꾸지 않고 새벽 4시 창을 만들려고
 *   새 표 talk_daily_usage(마이그레이션 *_talk_daily_usage.sql)에 계정 · 창 시작마다 한 줄을 둔다. 표가 없으면(적용 전) 계량기는 null → 지금 하루 말 수 그대로.
 * 결제 · 충전 · 쿠폰 · 요금제는 없다(사장님 결정 전 — #637). 원가(원 · 토큰)는 손님 화면에 보이지 않는다(R-USE-1).
 * 규칙 시험: scripts/talk-daily-limit.test.ts
 */
type Env = Record<string, string | undefined>;

export const TALK_DAILY_LIMIT_ENABLED_ENV = "TALK_DAILY_LIMIT_ENABLED";
export const TALK_DAILY_LIMIT_RESET_HOUR_ENV = "TALK_DAILY_LIMIT_RESET_HOUR";
/** 기본값 근거로만 쓰는 한 마디 원가(원) — 화면 · 응답에는 싣지 않는다 */
export const TALK_TURN_COST_KRW_HINT = 20;
const DEFAULT_RESET_HOUR = 4;

/** 다 썼을 때 띠 안 단추 — 사용량은 내 설정 맨 위 카드(실측 2-7-1: 별도 화면 없음). 참고 앱의 '요금제 보기' 자리(요금제가 없어 사용량으로) */
export const DAILY_LIMIT_LINK = Object.freeze({ href: "/plan/my", label: "사용량 보기" });

export type DailyLimitConfig = { allowance: number; resetHour: number };

export const dailyLimitEnabled = (env: Env = process.env) => env[TALK_DAILY_LIMIT_ENABLED_ENV]?.trim() === "1";

const resetHourOf = (raw: string | undefined) => {
  const text = raw?.trim();
  if (!text || !/^\d{1,2}$/.test(text)) return DEFAULT_RESET_HOUR;
  const hour = Number(text);
  return hour <= 23 ? hour : DEFAULT_RESET_HOUR;
};

/** 꺼져 있으면 null(지금 하루 말 수 그대로) */
export function dailyLimitConfig(operator: boolean, env: Env = process.env): DailyLimitConfig | null {
  if (!dailyLimitEnabled(env)) return null;
  return { allowance: accountLimit("talk-turns", operator, env), resetHour: resetHourOf(env[TALK_DAILY_LIMIT_RESET_HOUR_ENV]) };
}

const KST_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;
/** 지금이 든 하루 창 — 한국 시각 resetHour 시 ~ 다음 날 resetHour 시 */
export function dailyWindow(now: Date, resetHour: number): { start: Date; resetAt: Date } {
  const shifted = new Date(now.getTime() + KST_MS - resetHour * 3_600_000);
  const day = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
  const start = day - KST_MS + resetHour * 3_600_000;
  return { start: new Date(start), resetAt: new Date(start + DAY_MS) };
}

/**
 * 대화의 '오늘' 창 — 하루 말 수가 지금 쓰는 창과 같다: 하루 한도가 켜져 있으면 한국 시각 resetHour 시 창, 꺼져 있으면 공유 카운터의 창(세계 표준시 0시 = 한국 오전 9시).
 * '내일 다시'라고 말하는 대화의 한도(하루 말 수 · 대화 비용 상한 lib/talk/plan-cap.ts)는 모두 이 창으로 센다 — 모든 '내일'이 같은 때를 말한다
 */
export function talkDayWindow(now: Date, env: Env = process.env): { start: Date; resetAt: Date } {
  return dailyLimitEnabled(env) ? dailyWindow(now, resetHourOf(env[TALK_DAILY_LIMIT_RESET_HOUR_ENV])) : usageWindow(now);
}

/*
 * 저장소 — 운영은 lib/talk/daily-limit-supabase.ts(표 talk_daily_usage · 함수 bump/refund_talk_daily_usage), 시험 · 미리보기는 아래 메모리.
 * bump 는 '한도 안이면 하나 올리기'를 한 번에(동시에 와도 한도를 넘지 않는다). null = 저장소를 쓸 수 없음.
 */
export interface DailyUsageStore {
  bump(userId: string, windowStart: string, allowance: number): Promise<{ ok: boolean; used: number } | null>;
  refund(userId: string, windowStart: string): Promise<boolean>;
  used(userId: string, windowStart: string): Promise<number | null>;
}

export function memoryDailyUsageStore(): DailyUsageStore {
  const rows = new Map<string, { turns: number; refunds: number }>();
  const row = (userId: string, windowStart: string) => { const key = `${userId}|${windowStart}`; let found = rows.get(key); if (!found) rows.set(key, found = { turns: 0, refunds: 0 }); return found; };
  return {
    async bump(userId, windowStart, allowance) {
      const found = row(userId, windowStart), used = found.turns - found.refunds;
      if (used >= allowance) return { ok: false, used };
      found.turns += 1;
      return { ok: true, used: used + 1 };
    },
    async refund(userId, windowStart) { const found = row(userId, windowStart); found.refunds = Math.min(found.turns, found.refunds + 1); return true; },
    async used(userId, windowStart) { const found = rows.get(`${userId}|${windowStart}`); return found ? found.turns - found.refunds : 0; },
  };
}

export type DailyAdmit = { ok: true; used: number; remaining: number } | { ok: false; retryAfterSeconds: number; resetAt: Date };

export function dailyLimitMeter(store: DailyUsageStore, config: DailyLimitConfig, now: () => Date = () => new Date()) {
  const window = () => { const at = now(); return { at, ...dailyWindow(at, config.resetHour) }; };
  return {
    /** 이 차례를 받을까 — 받으면 하나 센다. null = 저장소를 쓸 수 없음(부르는 쪽이 지금 하루 말 수로) */
    async admit(userId: string): Promise<DailyAdmit | null> {
      const { at, start, resetAt } = window();
      const refuse = (): DailyAdmit => ({ ok: false, retryAfterSeconds: Math.max(1, Math.ceil((resetAt.getTime() - at.getTime()) / 1000)), resetAt });
      if (config.allowance <= 0) return refuse();
      const result = await store.bump(userId, start.toISOString(), config.allowance).catch(() => null);
      if (!result) return null;
      return result.ok ? { ok: true, used: result.used, remaining: Math.max(0, config.allowance - result.used) } : refuse();
    },
    /** 우리 쪽 오류로 끊긴 차례를 돌려준다(R-USE-5) — 센 것보다 많이 돌려주지 않는다 */
    async refund(userId: string): Promise<boolean> {
      return store.refund(userId, window().start.toISOString()).catch(() => false);
    },
    /** 내 설정 사용량 카드 — 쓴 양을 못 읽으면 null(지어내지 않는다) */
    async usage(userId: string): Promise<TalkUsage> {
      const { start, resetAt } = window();
      const used = await store.used(userId, start.toISOString()).catch(() => null);
      return used === null ? { limit: config.allowance, used: null, resetAt: null, source: "none", period: "day" } : { limit: config.allowance, used: Math.max(0, used), resetAt, source: "counter", period: "day" };
    },
  };
}
export type DailyLimitMeter = ReturnType<typeof dailyLimitMeter>;
