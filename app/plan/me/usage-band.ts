import { BUNDLE_PRODUCT_NAME } from "../../../lib/payments/domain";
import type { PaymentHistoryItem } from "../../../lib/payments/plan-orders";

/*
 * 내 계정 맨 위 이용 상태 띠 — 그 계정에 맞을 때만 보인다(2026-12-20 마지막 다듬기 · 규칙 시험 scripts/rule-final-ui-pass.test.ts U2).
 * 예전에는 권한 답(/api/plan/access)의 '모두 열림'만 보고 띠를 그려, 한 번도 결제하지 않은 운영자 · 미리보기 계정에도 '모든 사업계획서 이용 중'이 떴다.
 *   결제 완료(done) 사업계획서 주문(사업계획서 · 옛 묶음 상품)이 있을 때만 '이용 중' 띠 — '모두'는 권한 답이 모두 열림일 때만, 아니면 '결제한'
 *   권한을 확인하지 못했으면(unknown) 경고 띠 그대로 · 결제가 없으면 띠 없음(대신 넣는 글 없음)
 * 결제 · 권한 판단은 바꾸지 않는다 — 이미 받은 결제 내역(/api/auth/payments)을 읽기만 한다.
 */
export type UsageState = "all" | "some" | "free" | "unknown";
/** 권한 판정과 같은 상품 이름(lib/payments/plan-orders.ts PLAN_PRODUCT_NAME — 그 파일은 서버 전용이라 화면에서 부르지 않는다. 같은지는 규칙 시험이 그 값으로 본다) */
const PLAN_PRODUCT_NAME = "사업계획서 플랜 빌더";
const PLAN_ORDERS = new Set([PLAN_PRODUCT_NAME, BUNDLE_PRODUCT_NAME]);

export function usageBand(usage: UsageState, payments: readonly PaymentHistoryItem[] | null): "all" | "some" | "unknown" | null {
  if (usage === "unknown") return "unknown";
  const paid = (payments ?? []).some((item) => item.status === "done" && PLAN_ORDERS.has(item.orderName));
  if (!paid) return null;
  return usage === "all" ? "all" : "some";
}
