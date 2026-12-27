import { getServerSupabase } from "./persistence";

/*
 * 무료 기능 하루 상한 — 자리를 먼저 잡고(쓰기 전에), 실패하면 돌려준다(2026-12-05 홈페이지 무료).
 *
 * 예전엔 '오늘 몇 번 썼나 세기 → AI 부르기 → 기록' 순서라 동시에 온 요청이 모두 통과했고,
 * 사진 하루 상한은 서버 한 대의 메모리 카운터라 서버마다 따로 셌다(독립 검토 2026-12-05).
 * 운영은 DB 한 문장(bump_daily_usage — 마이그레이션 20261208100000_daily_usage_counters.sql)으로 잡아 동시에 와도 넘지 않는다.
 * DB 를 읽지 못하면 '모름'(null) — 부르는 쪽이 막는다(열어 두면 손실이 쌓인다). 로컬 데모(DB 없음)는 메모리로 센다.
 */
/* landing-ai-photos: 홈페이지 사진 · 로고 AI 만들기(손님마다) · landing-ai-photos-all: 그 기능의 하루 전체 합계(모든 손님 — 값이 드는 호출의 안전판). DB 의 kind 칸은 글자라 표를 바꾸지 않아도 된다 */
/* landing-ai-drafts: 홈페이지 AI 시안 그림(한 번 = 그림 셋, lib/landing/design-mockup.ts) · landing-ai-drafts-all: 그 하루 전체 합계 */
/* cs-reply-draft: 홈페이지 문의 AI 답 초안(owner = 홈페이지 id) · cs-reply-draft-all: 그 하루 전체 합계(owner "all") · cs-reply-regen: 다시 쓰기(홈페이지마다) — lib/cs-reply/server.ts */
/* landing-ai-fill-all: 글 채우기의 하루 전체 합계(owner "all" — 계정 한도를 풀어 둔 동안에도 하루에 나가는 값에 끝이 있게, 2026-12-24) */
/* plan-free: 무료 사업계획서 새로 쓰기(계정마다) · plan-free-all: 그 하루 전체 합계(owner "all") · plan-free-doc:<계획서>: 이미 시작한 계획서 표시(날짜 없는 줄) · plan-free-gone:<계획서>: 지운 계획서 표시(날짜 없는 줄) · plan-paid:<계획서>: 예전에 돈을 낸 계획서 표시(날짜 없는 줄) · plan-work: 계획서 일로 쓴 AI 값(계정마다, bytes 칸 = 원) · plan-work-all: 그 하루 전체 합계(owner "all") · plan-extra(-all): 계획서로 더 만드는 AI 일 — lib/plan-builder/free-plan.ts */
export type DailyUsageKind = "plan-free" | "plan-free-all" | `plan-free-doc:${string}` | `plan-free-gone:${string}` | `plan-paid:${string}` | "plan-work" | "plan-work-all" | "plan-extra" | "plan-extra-all" | "landing-ai-fill" | "landing-ai-fill-all" | "upload-image" | "landing-ai-photos" | "landing-ai-photos-all" | "landing-ai-drafts" | "landing-ai-drafts-all" | "cs-reply-draft" | "cs-reply-draft-all" | "cs-reply-regen";

/** 사진 올리기 하루 상한(한국 날짜, 계정마다) — 장수와 바이트 합 둘 다(app/api/uploads) */
export const UPLOAD_DAILY_CAPS = {
  free: { count: 30, bytes: 50 * 1024 * 1024 },
  paid: { count: 200, bytes: 500 * 1024 * 1024 },
} as const;

export type DailyReserve =
  | { ok: true; used: number; release: () => Promise<void> }
  | { ok: false; reason: "limit" | "unavailable" };

export interface DailyUsageStore {
  /** 한도 안이면 쓴 횟수, 넘으면 -1, 못 읽으면 null */
  bump(kind: DailyUsageKind, owner: string, day: string, limit: number, bytes: number, byteLimit: number | null): Promise<number | null>;
  release(kind: DailyUsageKind, owner: string, day: string, bytes: number): Promise<void>;
}

const KST_MS = 9 * 60 * 60_000;
/** 한국 날짜(YYYY-MM-DD) */
export function kstDay(now: number = Date.now()): string {
  return new Date(now + KST_MS).toISOString().slice(0, 10);
}

/** 메모리 저장소 — 확인과 올리기가 한 번에(await 없이) 일어나 한 프로세스 안에서는 동시에 와도 넘지 않는다 */
export function memoryDailyUsageStore(): DailyUsageStore {
  const rows = new Map<string, { used: number; bytes: number }>();
  return {
    async bump(kind, owner, day, limit, bytes, byteLimit) {
      const key = `${kind}|${owner}|${day}`;
      const row = rows.get(key) ?? { used: 0, bytes: 0 };
      if (limit <= 0 || row.used >= limit || (byteLimit !== null && row.bytes + bytes > byteLimit)) return -1;
      row.used += 1; row.bytes += bytes; rows.set(key, row);
      return row.used;
    },
    async release(kind, owner, day, bytes) {
      const row = rows.get(`${kind}|${owner}|${day}`);
      if (row) { row.used = Math.max(0, row.used - 1); row.bytes = Math.max(0, row.bytes - bytes); }
    },
  };
}

type RpcClient = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }> };

export function supabaseDailyUsageStore(client: RpcClient): DailyUsageStore {
  return {
    async bump(kind, owner, day, limit, bytes, byteLimit) {
      const { data, error } = await client.rpc("bump_daily_usage", { p_kind: kind, p_owner: owner, p_day: day, p_limit: limit, p_bytes: bytes, p_byte_limit: byteLimit });
      if (error || typeof data !== "number") {
        console.error("[daily-usage]", JSON.stringify({ event: "bump_failed", kind, code: error?.code ?? null }));
        return null;
      }
      return data;
    },
    async release(kind, owner, day, bytes) {
      const { error } = await client.rpc("release_daily_usage", { p_kind: kind, p_owner: owner, p_day: day, p_bytes: bytes });
      if (error) console.error("[daily-usage]", JSON.stringify({ event: "release_failed", kind, code: error.code ?? null }));
    },
  };
}

let demoStore: DailyUsageStore | null = null;
export function defaultDailyUsageStore(): DailyUsageStore {
  const supabase = getServerSupabase();
  if (supabase) return supabaseDailyUsageStore(supabase as unknown as RpcClient);
  return (demoStore ??= memoryDailyUsageStore());
}

/** 오늘 자리를 하나 잡는다. 성공하면 release()로 돌려줄 수 있다(실패한 호출은 세지 않게) */
export async function reserveDailyUsage(
  kind: DailyUsageKind,
  owner: string,
  limit: number,
  options: { bytes?: number; byteLimit?: number | null; now?: number; store?: DailyUsageStore } = {},
): Promise<DailyReserve> {
  const store = options.store ?? defaultDailyUsageStore();
  const day = kstDay(options.now);
  const bytes = Math.max(0, Math.floor(options.bytes ?? 0));
  const used = await store.bump(kind, owner, day, limit, bytes, options.byteLimit ?? null).catch(() => null);
  if (used === null) return { ok: false, reason: "unavailable" };
  if (used < 0) return { ok: false, reason: "limit" };
  let released = false;
  return { ok: true, used, release: async () => { if (released) return; released = true; await store.release(kind, owner, day, bytes).catch(() => undefined); } };
}

/*
 * 잡은 자리로 일을 한다 — 돈이 드는 호출(AI)을 부르기 직전에 markSpent()를 부른다.
 * 그 뒤로는 무슨 일이 생겨도(저장 충돌 409 · 오류) 자리를 돌려주지 않는다 — 돌려주면 손님이 AI 가 도는 동안
 * 초안을 저장해 충돌을 일부러 내서 상한 없이 AI 를 쓸 수 있었다(독립 검토 2026-12-05). 부르기 전에 끝나면 돌려준다.
 */
export async function withDailySlot<T>(slot: { release: () => Promise<void> }, work: (markSpent: () => void) => Promise<T>): Promise<T> {
  let spent = false;
  try {
    return await work(() => { spent = true; });
  } finally {
    if (!spent) await slot.release();
  }
}

/** 사진 한 장의 하루 자리 — 결제 기록이 있는 계정은 .paid, 아니면 .free 상한(장수 · 바이트) */
export function reserveUploadSlot(userId: string, paidAccount: boolean, bytes: number, options: { now?: number; store?: DailyUsageStore } = {}): Promise<DailyReserve> {
  const cap = paidAccount ? UPLOAD_DAILY_CAPS.paid : UPLOAD_DAILY_CAPS.free;
  return reserveDailyUsage("upload-image", userId, cap.count, { bytes, byteLimit: cap.bytes, ...options });
}
