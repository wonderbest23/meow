import { NextResponse } from "next/server";
import { requireAuthenticatedIdentity } from "../../../../lib/api-auth";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { HOMEPAGE_WORK_MESSAGES } from "../../../../lib/landing/homepage-work";
import { tellOperator } from "../../../../lib/payments/homepage-work-notices";
import { normalizePurchaseDomain, validateRegistrant } from "../../../../lib/landing/domain-purchase";
import { checkDomainAvailability } from "../../../../lib/landing/domain-availability";
import { scheduleDomainAutoRegistration } from "../../../../lib/payments/paid-notice-schedule";
import { askHomepageAddress, askHomepageFix, HomepageWorkFailure, homepageWorkViewFor, setHomepageAlertPhone } from "../../../../lib/payments/homepage-work-orders";

export const runtime = "nodejs";

/*
 * 홈페이지 대신 만들기 · 한 달 관리 — 손님 쪽(내 주문만).
 * GET  ?planId=                      — 지금 단계 · 남은 고치기 · 새로 맡길 수 있는지
 * POST { planId, action: "fix", text }                    — 고쳐 주세요
 * POST { planId, action: "address", domain, registrant, agreed, alerts? }  — 공개한 뒤 내 주소 정하기(이용자 명의로 등록한다)
 * 공개는 홈페이지 공개 길 그대로 — 거기서 완성으로 적는다(landing/publish 라우트).
 */
const headers = { "Cache-Control": "private, no-store, max-age=0" };
const reply = (code: string, status: number, message: string = HOMEPAGE_WORK_MESSAGES[code as keyof typeof HOMEPAGE_WORK_MESSAGES]) => NextResponse.json({ error: { code, message } }, { status, headers });

function failure(error: unknown) {
  if (error instanceof Error && error.message === "ACCOUNT_LOGIN_REQUIRED") return reply("ACCOUNT_LOGIN_REQUIRED", 401);
  if (error instanceof HomepageWorkFailure) return reply(error.code, error.status, error.message);
  console.error("[homepage-work] failed", error);
  return reply("HOMEPAGE_WORK_FAILED", 500);
}

const view = async (ownerId: string, ownerHash: string, planId: string) => NextResponse.json(await homepageWorkViewFor(ownerId, ownerHash, planId), { headers });

export async function GET(request: Request) {
  const planId = new URL(request.url).searchParams.get("planId")?.trim().slice(0, 60);
  if (!planId) return reply("PLAN_REQUIRED", 400);
  try {
    const identity = await requireAuthenticatedIdentity();
    return await view(identity.userId, identity.hash, planId);
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  const limited = await enforceRateLimit("homepage-work", request, { limit: 20, windowMs: 60 * 60_000, message: HOMEPAGE_WORK_MESSAGES.RATE_LIMITED });
  if (limited) return limited;
  const body = await request.json().catch(() => null) as { planId?: unknown; action?: unknown; text?: unknown; domain?: unknown; registrant?: unknown; agreed?: unknown; alerts?: unknown } | null;
  const planId = typeof body?.planId === "string" ? body.planId.trim().slice(0, 60) : "";
  if (!planId) return reply("PLAN_REQUIRED", 400);
  try {
    const { userId, hash } = await requireAuthenticatedIdentity();
    if (body?.action === "fix") {
      const order = await askHomepageFix(userId, planId, typeof body.text === "string" ? body.text : "");
      await tellOperator("fix", order.orderId);
      return await view(userId, hash, planId);
    }
    if (body?.action === "address") {
      if (body.agreed !== true) return reply("CONSENT_REQUIRED", 400);
      const domain = normalizePurchaseDomain(typeof body.domain === "string" ? body.domain : "");
      if (!domain) return reply("DOMAIN_INVALID", 400);
      const registrant = validateRegistrant(body.registrant);
      if (!registrant.ok) return reply("REGISTRANT_INVALID", 400, registrant.message);
      if (await checkDomainAvailability(domain) === "taken") return reply("DOMAIN_TAKEN", 409);
      const order = await askHomepageAddress(userId, planId, domain, registrant.value);
      /* 문의 문자를 이 번호로 받겠다고 함께 고른 때만. 못 적어도 주소는 그대로 — 홈페이지 화면의 '문의 알림'에서 다시 적을 수 있다 */
      if (body.alerts === true) await setHomepageAlertPhone(hash, planId, registrant.value.phone).catch(error => console.error("[homepage-work] alert phone failed", error));
      await tellOperator("address", order.orderId, domain);
      scheduleDomainAutoRegistration(order.orderId);
      return await view(userId, hash, planId);
    }
    return reply("INVALID_REQUEST", 400);
  } catch (error) { return failure(error); }
}
