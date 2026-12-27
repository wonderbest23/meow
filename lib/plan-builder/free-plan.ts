import { NextResponse } from "next/server";
import { defaultDailyUsageStore, kstDay, supabaseDailyUsageStore, type DailyUsageKind, type DailyUsageStore } from "../daily-usage";
import { withUsageContext } from "../llm/usage-context";
import { PLAN_EXTRA_DAILY_LIMIT, PLAN_EXTRA_DAILY_TOTAL, PLAN_FREE_DAILY_LIMIT, PLAN_FREE_DAILY_TOTAL, PLAN_LIMIT_CODE, PLAN_USED_CODE, PLAN_WORK_DAILY_TOTAL_KRW, PLAN_WORK_KRW, PLAN_WORK_LIMIT_KRW } from "../payments/domain";
import { getServerSupabase } from "../persistence";

/*
 * 무료 사업계획서의 하루 몫(2026-12-27 사장님: "계획서 자체가 무료로 나오는 게 맞겠네, 100명 한정이 아니라").
 *
 * 사업계획서는 누구에게나 무료지만 한 편 쓸 때마다 우리에게 AI 값이 든다. 그래서 돈 대신 하루 몫으로 끝을 둔다:
 *   계정마다 하루 PLAN_FREE_DAILY_LIMIT 편 · 모두 합쳐 하루 PLAN_FREE_DAILY_TOTAL 편(한국 날짜). 숫자는 lib/payments/domain.ts 한 곳.
 * 편을 세는 자리는 여기 하나다 — AI 로 계획서를 쓰기 시작하는 길은 모두 쓰기 바로 앞에서 startFreePlan 을 부른다(규칙 시험 scripts/rule-plan-free.test.ts ⑧).
 *   한 편은 한 번만 센다: 시작한 계획서에는 날짜 없는 표시(plan-free-doc:<계획서>)를 남겨, 이어 쓰기 · 다시 시도 · 두 번 누르기는 몫을 더 쓰지 않는다.
 *   사업을 지우고 새로 만들어도 오늘 몫은 돌아오지 않는다 — 문서가 아니라 날짜로 센다.
 *   지운 계획서의 번호로는 다시 쓰지 않는다(plan-free-gone:<계획서>) — 번호는 화면이 정해 보내므로, 같은 번호로 되살리면 '이미 시작한 계획서'로 보여 몫 없이 전부 다시 쓸 수 있었다.
 *   예전에 돈을 낸 계획서는 몫과 상관없이 쓴다(paidBefore).
 * 편 수는 '새로 시작하는 편'만 센다. 시작한 계획서가 그 뒤로 쓰는 AI 값은 takePlanWork 가 따로 센다(2026-12-27 독립 검토 2차 — 같은 항목을 한꺼번에 여러 번 ·
 *   다 쓴 계획서를 1분마다 · 쓰는 동안 답을 바꿔 결과를 버리게 하면 AI 를 끝없이 부를 수 있었다). 계획서를 쓰는 AI 호출은 모두 그 안에서 부른다(규칙 시험 scripts/rule-plan-work-end.test.ts ⑦).
 *   몫을 못 읽으면 시작하지 않는다 — 열어 두면 값이 끝없이 나간다(lib/daily-usage.ts 와 같은 규칙).
 * 표는 새로 만들지 않았다 — daily_usage_counters 의 kind 칸은 글자라 종류만 더한다.
 */

/** 날짜 없는 표시가 앉는 날(그 계획서는 언제 다시 와도 이미 시작한 것) */
export const PLAN_STARTED_DAY = "9999-12-31";
const startedKind = (planId: string): DailyUsageKind => `plan-free-doc:${planId}`;
const goneKind = (planId: string): DailyUsageKind => `plan-free-gone:${planId}`;
const workKind = (planId: string): DailyUsageKind => `plan-work:${planId}`;

export interface FreePlanStore extends DailyUsageStore {
  /** 이 표시가 이미 있는가 — 못 읽으면 던진다 */
  has(kind: DailyUsageKind, owner: string, day: string): Promise<boolean>;
  /** 이 줄에 쌓인 값(bytes 칸) — 못 읽으면 던진다 */
  spent(kind: DailyUsageKind, owner: string, day: string): Promise<number>;
}

type HasClient = Parameters<typeof supabaseDailyUsageStore>[0] & {
  from(table: string): { select(columns: string): { eq(column: string, value: string): { eq(column: string, value: string): { eq(column: string, value: string): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }> } } } };
};

export function supabaseFreePlanStore(client: HasClient): FreePlanStore {
  return {
    ...supabaseDailyUsageStore(client),
    async has(kind, owner, day) {
      const { data, error } = await client.from("daily_usage_counters").select("used").eq("kind", kind).eq("owner", owner).eq("day", day);
      if (error) throw error;
      return ((data ?? []) as Array<{ used: number }>).some((row) => row.used > 0);
    },
    async spent(kind, owner, day) {
      const { data, error } = await client.from("daily_usage_counters").select("bytes").eq("kind", kind).eq("owner", owner).eq("day", day);
      if (error) throw error;
      return ((data ?? []) as Array<{ bytes: number }>).reduce((sum, row) => sum + Number(row.bytes), 0);
    },
  };
}

/** 로컬 데모(DB 없음) — 같은 메모리 카운터에 표시만 따로 기억한다 */
export function memoryFreePlanStore(base: DailyUsageStore): FreePlanStore {
  const marks = new Set<string>(), sums = new Map<string, number>();
  const id = (kind: string, owner: string, day: string) => `${kind}|${owner}|${day}`;
  return {
    async bump(kind, owner, day, limit, bytes, byteLimit) {
      const used = await base.bump(kind, owner, day, limit, bytes, byteLimit);
      if (used !== null && used > 0) { marks.add(id(kind, owner, day)); sums.set(id(kind, owner, day), (sums.get(id(kind, owner, day)) ?? 0) + bytes); }
      return used;
    },
    async release(kind, owner, day, bytes) {
      await base.release(kind, owner, day, bytes);
      sums.set(id(kind, owner, day), Math.max(0, (sums.get(id(kind, owner, day)) ?? 0) - bytes));
    },
    async has(kind, owner, day) { return marks.has(id(kind, owner, day)); },
    async spent(kind, owner, day) { return sums.get(id(kind, owner, day)) ?? 0; },
  };
}

let demoStore: FreePlanStore | null = null;
export function defaultFreePlanStore(): FreePlanStore {
  const supabase = getServerSupabase();
  if (supabase) return supabaseFreePlanStore(supabase as unknown as HasClient);
  return (demoStore ??= memoryFreePlanStore(defaultDailyUsageStore()));
}

export type FreePlanStart = { ok: true } | { ok: false; reason: "mine" | "all" | "gone" | "work" | "unavailable" };

/** 두 자리(내 몫 · 모두 합친 몫)를 차례로 잡는다 — 뒤가 안 되면 앞을 돌려준다 */
async function reservePair(store: DailyUsageStore, owner: string, day: string, mine: { kind: DailyUsageKind; limit: number }, all: { kind: DailyUsageKind; limit: number }): Promise<{ ok: true; release(): Promise<void> } | { ok: false; reason: "mine" | "all" | "unavailable" }> {
  const own = await store.bump(mine.kind, owner, day, mine.limit, 0, null).catch(() => null);
  if (own === null) return { ok: false, reason: "unavailable" };
  if (own < 0) return { ok: false, reason: "mine" };
  const back = () => store.release(mine.kind, owner, day, 0).catch(() => undefined);
  const sum = await store.bump(all.kind, "all", day, all.limit, 0, null).catch(() => null);
  if (sum === null || sum < 0) { await back(); return { ok: false, reason: sum === null ? "unavailable" : "all" }; }
  return { ok: true, release: async () => { await back(); await store.release(all.kind, "all", day, 0).catch(() => undefined); } };
}

/** 이 계획서를 지금 AI 로 쓰기 시작해도 되는가 — 되면 오늘 몫을 하나 쓴다. 이미 시작한 계획서면 몫을 쓰지 않고 된다 */
export async function startFreePlan(input: { userId: string; ownerHash: string; planId: string; paidBefore?: boolean; store?: FreePlanStore; now?: number; recheckMs?: readonly number[] }): Promise<FreePlanStart> {
  if (!input.userId || !input.ownerHash || !input.planId) return { ok: false, reason: "unavailable" };
  const store = input.store ?? defaultFreePlanStore(), kind = startedKind(input.planId), day = kstDay(input.now);
  try {
    const [gone, marked, used, today] = await Promise.all([
      store.has(goneKind(input.planId), input.userId, PLAN_STARTED_DAY), store.has(kind, input.userId, PLAN_STARTED_DAY),
      store.spent(workKind(input.planId), input.ownerHash, PLAN_STARTED_DAY), store.spent("plan-work-all", "all", day),
    ]);
    const started = marked || !!input.paidBefore;
    if (gone && !input.paidBefore) return { ok: false, reason: "gone" };
    // 쓸 값이 남지 않았으면 시작시켜 놓고 몇 분 뒤 실패하게 두지 않는다
    if (used + PLAN_WORK_KRW.section > PLAN_WORK_LIMIT_KRW) return { ok: false, reason: "work" };
    if (today + (started ? PLAN_WORK_KRW.section : PLAN_WORK_KRW.facts + PLAN_WORK_KRW.whole) > PLAN_WORK_DAILY_TOTAL_KRW) return { ok: false, reason: "all" };
    if (started) return { ok: true };
  } catch { return { ok: false, reason: "unavailable" }; }
  const slot = await reservePair(store, input.userId, day, { kind: "plan-free", limit: PLAN_FREE_DAILY_LIMIT }, { kind: "plan-free-all", limit: PLAN_FREE_DAILY_TOTAL });
  if (!slot.ok) {
    // 같은 계획서의 요청 여럿이 한꺼번에 오면(항목마다 · 두 번 누르기) 뒤의 것은 잠깐 자리가 없다 — 앞의 것이 이 계획서를 시작시켰는지 잠깐 기다려 다시 본다
    if (slot.reason !== "unavailable") for (const wait of input.recheckMs ?? [150, 350]) {
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (await store.has(kind, input.userId, PLAN_STARTED_DAY).catch(() => false)) return { ok: true };
    }
    return slot;
  }
  const mark = await store.bump(kind, input.userId, PLAN_STARTED_DAY, 1, 0, null).catch(() => null);
  if (mark === null) { await slot.release(); return { ok: false, reason: "unavailable" }; }
  // 같은 계획서를 두 번 눌러 다른 요청이 먼저 표시했다 — 이 요청의 몫은 돌려준다(한 편은 한 번만 센다)
  if (mark < 0) await slot.release();
  return { ok: true };
}

export type PlanWork = keyof typeof PLAN_WORK_KRW;
type PlanWorkOptions = { store?: FreePlanStore; now?: number };
/** 쓸 값이 남지 않아 AI 를 부르지 않았다 */
export class PlanWorkRefused extends Error {
  constructor(readonly reason: "work" | "all" | "unavailable") { super("PLAN_WORK_REFUSED"); }
}
/** 줄 수가 아니라 값으로만 끝을 둔다(bump_daily_usage 의 횟수 칸은 넘지 않을 큰 수) */
const ANY_COUNT = 1_000_000;

/**
 * AI 로 계획서를 쓰기 바로 앞에 그 일의 값을 잡는다 — 이 계획서 몫(처음부터 끝까지)과 모두 합친 오늘 몫. 어느 하나라도 넘으면 부르지 않는다.
 * run 안에서 부른 AI 가 모두 '값이 나가지 않은 실패'(크레딧 부족 · 요청 많음 · 서버 오류)면 잡은 값을 돌려준다 — 우리 쪽 장애로 손님의 계획서가 막히지 않게.
 * 끊거나 시간이 넘은 호출은 값이 나갔을 수 있어 돌려주지 않는다. 결과를 저장하지 못해도 돌려주지 않는다.
 */
export async function takePlanWork(job: { ownerHash: string; planId: string }, work: PlanWork, options: PlanWorkOptions = {}): Promise<{ ok: false; reason: PlanWorkRefused["reason"] } | { ok: true; run<T>(call: () => Promise<T>): Promise<T> }> {
  const store = options.store ?? defaultFreePlanStore(), krw = PLAN_WORK_KRW[work], day = kstDay(options.now), kind = workKind(job.planId);
  const own = await store.bump(kind, job.ownerHash, PLAN_STARTED_DAY, ANY_COUNT, krw, PLAN_WORK_LIMIT_KRW).catch(() => null);
  if (own === null || own < 0) return { ok: false, reason: own === null ? "unavailable" : "work" };
  const back = () => store.release(kind, job.ownerHash, PLAN_STARTED_DAY, krw).catch(() => undefined);
  const sum = await store.bump("plan-work-all", "all", day, ANY_COUNT, krw, PLAN_WORK_DAILY_TOTAL_KRW).catch(() => null);
  if (sum === null || sum < 0) { await back(); return { ok: false, reason: sum === null ? "unavailable" : "all" }; }
  return {
    ok: true,
    async run(call) {
      const spend = { charged: false };
      try { return await withUsageContext({ planId: job.planId, ownerHash: job.ownerHash, spend }, call); }
      finally { if (!spend.charged) await Promise.all([back(), store.release("plan-work-all", "all", day, krw).catch(() => undefined)]); }
    },
  };
}

/** takePlanWork 를 잡고 바로 부른다 — 못 잡으면 PlanWorkRefused 를 던진다 */
export async function withPlanWork<T>(job: { ownerHash: string; planId: string }, work: PlanWork, call: () => Promise<T>, options?: PlanWorkOptions): Promise<T> {
  const taken = await takePlanWork(job, work, options);
  if (!taken.ok) throw new PlanWorkRefused(taken.reason);
  return taken.run(call);
}

/** 계획서를 지우기 바로 앞에 부른다 — 이 번호로는 다시 쓰기를 시작할 수 없다. 표시하지 못하면 던진다(부른 쪽이 지우지 않는다) */
export async function retireFreePlan(input: { userId: string; planId: string; store?: FreePlanStore }): Promise<void> {
  const marked = await (input.store ?? defaultFreePlanStore()).bump(goneKind(input.planId), input.userId, PLAN_STARTED_DAY, 1, 0, null);
  if (marked === null) throw new Error("PLAN_RETIRE_FAILED");
}

/** 계획서를 바탕으로 더 만드는 AI 일(홍보 키트 · 발표자료 · 제안서 · 다른 문서 맞추기)의 하루 몫 — 예전엔 '결제한 사업만'이 막아 주던 자리다 */
export async function startPlanExtra(input: { userId: string; store?: DailyUsageStore; now?: number }): Promise<FreePlanStart> {
  if (!input.userId) return { ok: false, reason: "unavailable" };
  const slot = await reservePair(input.store ?? defaultDailyUsageStore(), input.userId, kstDay(input.now), { kind: "plan-extra", limit: PLAN_EXTRA_DAILY_LIMIT }, { kind: "plan-extra-all", limit: PLAN_EXTRA_DAILY_TOTAL });
  return slot.ok ? { ok: true } : slot;
}

/** 몫이 찼을 때 손님이 읽는 한 줄 — 언제 다시 되는지와, 적은 것이 남아 있다는 것 */
export function planLimitMessage(reason: Exclude<FreePlanStart, { ok: true }>["reason"], what: "plan" | "extra" = "plan"): string {
  if (reason === "unavailable") return "지금은 시작하지 못했어요. 잠시 뒤에 다시 눌러 주세요.";
  if (reason === "gone") return "지운 사업계획서는 다시 쓸 수 없어요. 새 사업으로 만들어 주세요.";
  if (reason === "work") return "이 사업계획서는 AI가 쓸 수 있는 만큼 다 썼어요. 쓴 글은 그대로 있고, 새 사업으로 만들면 처음부터 다시 써 드려요.";
  if (what === "extra") return "오늘 만들 수 있는 만큼 다 만들었어요. 내일 다시 눌러 주세요.";
  return reason === "mine"
    ? `사업계획서는 하루에 ${PLAN_FREE_DAILY_LIMIT}편까지 무료로 써 드려요. 답은 그대로 있으니 내일 다시 눌러 주세요.`
    : "오늘 무료로 써 드리는 사업계획서가 모두 나갔어요. 답은 그대로 있으니 내일 다시 눌러 주세요.";
}

/** 몫이 찼을 때의 서버 답 — 화면마다 읽는 자리가 달라(code · error · message) 한 모양에 모두 싣는다 */
export function planLimitResponse(reason: Exclude<FreePlanStart, { ok: true }>["reason"], what: "plan" | "extra" = "plan") {
  const code = reason === "unavailable" ? "plan_start_unavailable" : reason === "gone" ? "plan_deleted" : reason === "work" ? PLAN_USED_CODE : PLAN_LIMIT_CODE;
  return NextResponse.json({ code, message: planLimitMessage(reason, what), started: false }, { status: reason === "unavailable" ? 503 : reason === "gone" ? 410 : reason === "work" ? 422 : 429, headers: { "Cache-Control": "private, no-store" } });
}
