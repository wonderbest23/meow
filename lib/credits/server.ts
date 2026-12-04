import { getServerSupabase } from "../persistence";
import { creditConfig, type CreditPlan } from "./config";
import { creditMeter, type CreditMeter } from "./meter";
import { summarizeCreditOrders, TALK_CREDIT_PRODUCT } from "./orders";
import { memoryCreditStore, type CreditStore } from "./store";
import { SupabaseCreditStore } from "./store-supabase";
import type { PaidCredits } from "./ledger";

/*
 * 대화 크레딧 서버 연결 — 스위치 TALK_CREDITS_ENABLED=1 + 숫자 설정 + 운영자 계정일 때만 계량기를 돌려준다(아니면 null → 기존 하루 말 횟수 그대로).
 * 저장소: 운영 DB(표 talk_credit_ledger · talk_credit_settings)가 있으면 그것, DB 가 없는 미리보기 · 시험이면 프로세스 메모리 하나.
 * 산 것: payment_orders 의 끝난 'talk-credits' 주문(lib/credits/orders.ts).
 */
const MEMORY_KEY = "__oneulstartTalkCreditStore";
function store(): CreditStore {
  const supabase = getServerSupabase();
  if (supabase) return new SupabaseCreditStore(supabase);
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: CreditStore };
  return (holder[MEMORY_KEY] ??= memoryCreditStore());
}

export async function readCreditOrders(ownerId: string, now = new Date()): Promise<PaidCredits & { plan: CreditPlan }> {
  const supabase = getServerSupabase();
  if (!supabase) return { balance: 0, tickets: {}, plan: "free" };
  const { data, error } = await supabase.from("payment_orders").select("status, confirmed_at, created_at, opportunity").eq("owner_id", ownerId).eq("status", "done").eq("opportunity->>product", TALK_CREDIT_PRODUCT).limit(500);
  if (error) return { balance: 0, tickets: {}, plan: "free" };
  return summarizeCreditOrders(data ?? [], now);
}

export function talkCreditMeter(operator: boolean, env: Record<string, string | undefined> = process.env): CreditMeter | null {
  if (!operator) return null;
  const config = creditConfig(env);
  if (!config) return null;
  return creditMeter({ store: store(), config, orders: (ownerId) => readCreditOrders(ownerId), now: () => new Date() });
}
