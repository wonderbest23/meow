// 플랜 빌더 접근 권한 — 서버 한 곳에서 판정한다. 화면과 API가 같은 규칙을 보도록 판정 로직을 여기서만 정의한다.
// 2026-12-27 부터 사업계획서는 무료다: 로그인하면 모든 계획서가 열린다(paid = 열려 있음). 결제 기록은 예전 구매를 알아볼 때만 읽고,
// 못 읽어도 여는 데는 상관없다. AI 를 쓰는 양의 끝은 권한이 아니라 하루 몫이 정한다(free-plan.ts).

import { isEditorPreviewAccount } from "../landing/editor-preview";
import { chaptersForType } from "./blueprint";
import { getAuthenticatedUser } from "../account-auth";
import { paidPlanEntitlement, type PaidPlanEntitlement } from "../payments/plan-orders";

export type AccessReason = "ok" | "login_required";

export interface PlanAccess {
  authenticated: boolean;
  /** 로그인한 계정 id — 하루 몫을 세는 주인 */
  userId: string | null;
  email: string | null;
  /** 이 사람의 계획서가 열려 있는지 — 2026-12-27 부터 로그인하면 늘 true(무료). 이름은 화면 · 서버 여러 곳이 같은 뜻(열림)으로 읽어 그대로 둔다 */
  paid: boolean;
  /** 예전 전체 이용권 보유 여부(운영자 시험 계정 포함) — 내 계정 화면의 이용 표시만 가른다 */
  allAccess: boolean;
  /** 예전에 계획서를 산 적이 있는지 */
  hasAnyPaid: boolean;
  /** 이 플랜을 예전에 돈 내고 샀는지 — 산 계획서는 무료 하루 몫과 상관없이 쓴다(free-plan.ts paidBefore) */
  paidBefore: boolean;
}

/** 현재 요청자의 플랜 빌더 접근 권한 */
export async function resolvePlanAccess(_planType?: string, planId?: string): Promise<PlanAccess> {
  const user = await getAuthenticatedUser();
  if (!user) return { authenticated: false, userId: null, email: null, paid: false, allAccess: false, hasAnyPaid: false, paidBefore: false };
  // 예전 구매를 못 읽어도 무료인 계획서는 열린다 — 그때는 산 적이 없는 사람처럼 하루 몫 안에서 쓴다
  const ent: PaidPlanEntitlement = await paidPlanEntitlement(user.id).catch(() => ({ allAccess: false, planIds: new Set<string>() }));
  // 운영자 테스트 계정(홈페이지 편집 미리보기와 같은 목록)
  const allAccess = isEditorPreviewAccount(user.email) || ent.allAccess;
  return {
    authenticated: true,
    userId: user.id,
    email: user.email ?? null,
    paid: true,
    allAccess,
    hasAnyPaid: allAccess || ent.planIds.size > 0,
    paidBefore: allAccess || (planId ? ent.planIds.has(planId) : false),
  };
}

/** 이 섹션을 생성 · 고칠 수 있는지 — 로그인만 본다 */
export function checkSectionAccess(access: Pick<PlanAccess, "authenticated">, _key?: string): AccessReason {
  return access.authenticated ? "ok" : "login_required";
}

/** 전체 섹션 수 (안내 문구용) */
export function totalSectionsForType(planType?: string): number {
  return chaptersForType(planType).reduce((n, ch) => n + ch.sections.length, 0);
}
