import { getServerSupabase } from "../persistence";
import { getPaymentOrder } from "./repository";
import { getRefundRequest } from "./refund-requests";
import { orderProduct } from "./refund-effects";
import { productName } from "./plan-orders";
import { DOMAIN_PURCHASE_REGISTRATION_AMOUNT } from "./domain";
import { readDomainRequest } from "../landing/domain-purchase";
import { homepageCareRefund, homepageCareTerms, homepageMakeRefund, openFixes, readHomepageWork } from "../landing/homepage-work";
import { listHomepageWork } from "./homepage-work-orders";
import { resolveTokenBalance } from "../landing/ai-tokens";

/*
 * 환불 판단 근거 — 약관의 '남은 만큼 환불'을 운영자가 DB 없이 계산할 수 있게 상품별 숫자와 제안 금액을 모은다.
 * 제안은 약관 공식(lib/platform-legal/domain.ts 환불 항목)대로이며, 연결 후 7일 이내 전액 같은 예외는 운영자가 판단한다.
 */

export type RefundBasis = { product: string; paidAt: string | null; lines: string[]; suggested: number | null; suggestedWhy: string };

const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
const MONTH_MS = 30 * 86_400_000;

export async function refundBasis(requestId: string, now = Date.now()): Promise<RefundBasis | null> {
  const request = await getRefundRequest(requestId);
  if (!request) return null;
  const order = await getPaymentOrder(request.orderId);
  if (!order) return null;
  const product = orderProduct(order);
  const planId = String((order.opportunity as { planId?: string } | null)?.planId ?? "");
  const paidAt = order.confirmedAt;
  const lines = [`상품: ${productName(product)} · ${won(order.amount)} · ${order.method === "TRANSFER" ? "계좌이체" : "카드"}`, `결제일: ${paidAt ? new Date(paidAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" }) : "기록 없음"}`];
  let suggested: number | null = null;
  let suggestedWhy = "";

  if (product === "domain" || product === "domain-purchase") {
    const request = readDomainRequest((order.opportunity as { domainRequest?: unknown }).domainRequest);
    const site = order.projectId ? await getServerSupabase()?.from("landing_sites").select("custom_domain").eq("project_id", order.projectId).maybeSingle() : null;
    if (request) lines.push(`도메인: ${request.domain} · ${request.status === "registered" ? `등록됨${request.registeredAt ? ` (${new Date(request.registeredAt).toLocaleDateString("ko-KR")})` : ""}` : "등록 전"}`);
    lines.push(`지금 연결된 주소: ${site?.data?.custom_domain ?? "없음"}`);
    const months = paidAt ? Math.min(12, Math.max(1, Math.ceil((now - Date.parse(paidAt)) / MONTH_MS))) : null;
    if (product === "domain-purchase" && request?.status !== "registered") { suggested = order.amount; suggestedWhy = "등록 전 — 전액"; }
    else if (months !== null) {
      /* 기준은 그 주문에 낸 돈(예전 가격 주문도 맞게) — 대신 사 드린 주문은 등록비를 뺀 연결·호스팅 몫만 */
      const base = Math.max(0, product === "domain-purchase" ? order.amount - DOMAIN_PURCHASE_REGISTRATION_AMOUNT : order.amount);
      suggested = Math.floor(base * (12 - months) / 12);
      suggestedWhy = `${months}개월 사용(일부라도 쓴 달은 한 달) → ${12 - months}개월분${product === "domain-purchase" ? ` · 등록비 ${won(DOMAIN_PURCHASE_REGISTRATION_AMOUNT)} 제외` : ""}. 연결 후 7일 이내면 전액`;
    }
  } else if (product === "homepage-make" || product === "homepage-care") {
    /* 맡긴 일의 기록(lib/landing/homepage-work.ts) — 약관의 환불 기준과 같은 셈. 약관은 '요청한 때'로 정하므로 처리가 늦어도 손님 몫이 줄지 않게 요청한 때로 센다 */
    const asked = Date.parse(request.createdAt) || now;
    lines.push(`환불 요청: ${new Date(asked).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} — 이때로 계산`);
    const work = readHomepageWork((order.opportunity as { work?: unknown } | null)?.work);
    const day = (at?: string) => (at ? new Date(at).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" }) : "아직");
    if (product === "homepage-make") {
      const domain = readDomainRequest((order.opportunity as { domainRequest?: unknown } | null)?.domainRequest);
      const address = domain?.status === "registered" ? { registeredAt: domain.registeredAt ?? work.approvedAt } : null;
      lines.push(`도메인: ${domain ? `${domain.domain} · ${address ? "등록됨" : "등록 전"}` : "아직 신청하지 않음"}`);
      lines.push(`시작: ${day(work.startedAt)} · 완성 알림: ${day(work.readyAt)} · 공개: ${day(work.approvedAt)} · 수정 요청 ${work.fixes.length}회`);
      ({ suggested, why: suggestedWhy } = homepageMakeRefund(order.amount, work, address, asked));
    } else if (paidAt) {
      const orders = order.ownerId ? await listHomepageWork({ ownerId: order.ownerId, planId }) : [];
      const term = homepageCareTerms(orders.filter(item => item.kind === "care")).find(item => item.orderId === order.orderId) ?? homepageCareTerms([{ paidAt }])[0];
      lines.push(`관리 기간: ${day(term.from)} ~ ${day(term.until)} · 수정 완료 ${work.fixes.filter(fix => fix.doneAt).length}회 · 남은 요청 ${openFixes(work).length}건`);
      ({ suggested, why: suggestedWhy } = homepageCareRefund(order.amount, work, term.until, asked));
    }
  } else if (product === "tokens" && planId && order.ownerId) {
    const balance = await resolveTokenBalance(order.ownerId, planId);
    lines.push(`토큰: 충전 ${balance.purchased.toLocaleString("ko-KR")} · 사용 ${balance.used.toLocaleString("ko-KR")} · 남음 ${balance.remaining.toLocaleString("ko-KR")}`);
    const fresh = paidAt ? now - Date.parse(paidAt) <= 7 * 86_400_000 : false;
    if (fresh && balance.used === 0) { suggested = order.amount; suggestedWhy = "충전 7일 이내·미사용 — 전액"; }
    else if (balance.purchased > 0) {
      // 먼저 충전한 것부터 쓰므로 이 묶음의 남은 몫은 '남은 토큰'과 '이 묶음 크기' 중 작은 쪽(여러 묶음이면 근사)
      const pack = balance.packSize;
      const left = Math.min(pack, balance.remaining);
      suggested = Math.floor(order.amount * left / pack);
      suggestedWhy = `이 묶음 ${pack.toLocaleString("ko-KR")} 중 ${left.toLocaleString("ko-KR")} 남음(여러 번 충전했다면 근사)`;
    }
  } else if (product === "regen") {
    // 다시 생성 10회는 2026-11-30 판매를 마쳤다(결제한 계획서는 AI로 다시 쓰지 않는다). 그날부터 쓸 수 없으므로 쓰지 않은 몫을 돌려준다 — 예전 쓴 기록은 운영자가 확인한다
    lines.push("다시 생성 10회 — 판매를 마친 예전 상품(2026-11-30). 그날부터 쓸 수 없어요.");
    suggested = order.amount;
    suggestedWhy = "판매 종료로 쓸 수 없게 된 상품 — 전액(예전에 이 묶음을 실제로 썼다면 운영자가 줄여 주세요)";
  }
  return { product, paidAt, lines, suggested, suggestedWhy };
}
