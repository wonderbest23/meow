import { NextResponse } from "next/server";
import { enforceRateLimit } from "./rate-limit";
import { isEditorPreviewAccount } from "./landing/editor-preview";
import { paidHomepagePlanIds, paidPlanEntitlement } from "./payments/plan-orders";
import type { ProjectRecord } from "./service-domain";

/*
 * 사업(프로젝트) 안에서 AI·웹검색을 부르는 라우트의 공통 관문.
 *
 * 소유권만 확인하면, 무료 계정이 /api/plan/landing 으로 받은 프로젝트(그릇은 paid 로
 * 만들어진다)로 생성·검토 라우트를 반복 호출해 모델 비용을 무한히 쓸 수 있다.
 * 그래서 (1) 결제한 사업인지 서버에서 다시 보고 (2) 사람 단위로 호출 횟수를 묶는다.
 *  - 옛 결제 흐름 프로젝트: paymentStatus 가 paid / test_paid
 *  - 사업계획서에서 만든 프로젝트(source 가 plan-builder 이거나 planId 가 있다): 그 사업의 계획서를
 *    결제했거나(예전 홈페이지 · 묶음 주문 포함) 운영자 미리보기 계정이어야 한다. ensure_plan_project(0030 마이그레이션)가
 *    무료 사용자에게도 payment_status='paid' 로 그릇을 만들기 때문에 paymentStatus 만으로는 열지 않는다.
 *    2026-12-05 부터 홈페이지 편집은 무료지만(lib/landing/plan-entitlement.ts), 이 관문은 홈페이지 권한을 빌려 쓰지 않는다 —
 *    빌려 쓰면 무료 계정이 돈 드는 AI 라우트를 열게 된다.
 */

/* 예전 방식 사업의 AI 기능 — 2026-12-27 계획서가 무료가 된 뒤에도 새로 열지 않는다(예전 구매자만). 같은 일은 대화에서 무료로 한다 */
const PAYMENT_REQUIRED_MESSAGE = "이 기능은 예전에 구매한 사업에서만 쓸 수 있어요. 사업계획서와 홈페이지는 대화에서 무료로 만들 수 있어요.";

export type PlanEntitlementDeps = { paidPlanEntitlement: typeof paidPlanEntitlement; paidHomepagePlanIds: typeof paidHomepagePlanIds };
const defaultDeps: PlanEntitlementDeps = { paidPlanEntitlement, paidHomepagePlanIds };

export async function requireProjectAiAccess(
  request: Request,
  project: ProjectRecord,
  identity: { hash: string; userId: string | null; email?: string | null },
  deps: PlanEntitlementDeps = defaultDeps,
): Promise<Response | null> {
  const opportunity = (project.opportunity ?? {}) as { source?: string; planId?: unknown };
  const planId = typeof opportunity.planId === "string" ? opportunity.planId.trim() : "";
  if (opportunity.source === "plan-builder" || planId) {
    // 그릇은 paid 로 만들어지므로 paymentStatus 를 믿으면 안 된다 — 계획서 결제 여부를 본다
    const reason = await projectPlanEntitlement(planId, identity.userId, identity.email ?? null, deps);
    if (reason === "login_required") {
      return NextResponse.json({ error: { code: "LOGIN_REQUIRED", message: "로그인 후 이용할 수 있어요." } }, { status: 401 });
    }
    if (reason !== "ok") {
      return NextResponse.json({ error: { code: "PROJECT_PAYMENT_REQUIRED", message: PAYMENT_REQUIRED_MESSAGE } }, { status: 402 });
    }
  } else if (project.paymentStatus !== "paid" && project.paymentStatus !== "test_paid") {
    return NextResponse.json({ error: { code: "PROJECT_PAYMENT_REQUIRED", message: PAYMENT_REQUIRED_MESSAGE } }, { status: 402 });
  }

  // 쿠키 없이 IP 만 바꿔 오는 경우도 막도록 계정(없으면 소유 토큰) 단위로 센다
  return enforceRateLimit("project-ai", request, {
    limit: 20,
    windowMs: 60 * 60_000,
    key: identity.userId ?? identity.hash,
    message: "AI 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
  });
}

/** 그 사업을 결제했는지 — 계획서 주문(묶음 포함) · 예전 홈페이지 주문 · 운영자 미리보기 계정 */
export async function projectPlanEntitlement(planId: string, userId: string | null, email: string | null, deps: PlanEntitlementDeps = defaultDeps) {
  if (!userId) return "login_required" as const;
  if (!planId) return "payment_required" as const;
  const plans = await deps.paidPlanEntitlement(userId);
  if (plans.allAccess || plans.planIds.has(planId)) return "ok" as const;
  if ((await deps.paidHomepagePlanIds(userId)).has(planId)) return "ok" as const;
  if (email && isEditorPreviewAccount(email)) return "ok" as const;
  return "payment_required" as const;
}
