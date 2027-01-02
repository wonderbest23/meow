import { homepageAiDraftsOpenTo } from "../../../../lib/landing/design-look-config";
import { NextResponse } from "next/server";
import { requireGuestIdentity } from "../../../../lib/api-auth";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { loadPlanState } from "../../../../lib/plan-builder/plan-server-store";
import { resolvePlanAccess } from "../../../../lib/plan-builder/access";
import { findProjectIdByPlan } from "../../../../lib/project-repository";
import { ensureProjectForPlan } from "../../../../lib/plan-builder/project-bridge";
import { getLandingForProject, saveLandingDraft } from "../../../../lib/landing/repository";
import { landingDraftFromPlan, planLandingReadiness } from "../../../../lib/landing/from-plan";
import { seedLandingSourceSnapshot } from "../../../../lib/landing/source-update";
import { needsHomepagePick } from "../../../../lib/landing/pick-three";
import { homepageMakeHired } from "../../../../lib/payments/homepage-work-orders";
import { aiPhotosStatusFor } from "../../../../lib/landing/ai-photos-status";
import type { LandingSiteRecord } from "../../../../lib/landing/domain";

/*
 * 홈페이지 수정 · 공개는 무료다(2026-12-05 가격 개편) — 로그인한 주인이면 연다.
 * 저장 · 공개 라우트도 같은 규칙(lib/landing/plan-entitlement.ts)을 다시 확인한다.
 */
function editableFor(identity: { userId: string | null }) {
  return !!identity.userId;
}

export const runtime = "nodejs";

/*
 * 사업계획서로 만드는 홈페이지.
 *
 * GET  — 이 플랜에 이미 만든 홈페이지가 있는지 확인한다.
 * POST — 계획서 답변으로 초안을 만든다(이미 있으면 그대로 돌려준다 — 편집한 내용을 덮지 않는다).
 *
 * 홈페이지는 무료다(2026-12-05) — 로그인한 주인이면 만들고 고치고 공개한다.
 * 돈이 드는 AI 채우기만 하루 횟수로 묶는다(ai-fill 라우트, HOMEPAGE_AI_FILL_DAILY_LIMIT).
 */

async function planFor(planId: string) {
  const identity = await requireGuestIdentity();
  const state = await loadPlanState(identity.hash);
  const plan = state.plans.find((item) => item.id === planId) ?? null;
  return { identity, state, plan };
}

export async function GET(request: Request) {
  const planId = new URL(request.url).searchParams.get("planId");
  if (!planId) return NextResponse.json({ error: "planId required" }, { status: 400 });

  const { identity, plan } = await planFor(planId);
  if (!plan) return NextResponse.json({ error: "plan not found" }, { status: 404 });

  const projectId = await findProjectIdByPlan(planId, identity.hash);
  if (!projectId) return NextResponse.json({ site: null, projectId: null });

  const site = await getLandingForProject(projectId, identity.hash);
  return NextResponse.json(
    { site, projectId, editable: editableFor(identity) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  /* 홈페이지 화면을 열 때마다 부른다(이미 있으면 그대로 돌려줌) — 홈페이지·유지보수를 자주 오가면 20번에 막혔다 */
  const limited = await enforceRateLimit("plan-landing-create", request, {
    limit: 60,
    windowMs: 10 * 60_000,
    message: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
  });
  if (limited) return limited;

  const body = (await request.json().catch(() => ({}))) as { planId?: string };
  if (!body.planId) return NextResponse.json({ error: "planId required" }, { status: 400 });

  const { identity, plan } = await planFor(body.planId);
  if (!plan) return NextResponse.json({ error: "plan not found" }, { status: 404 });

  // 화면만 가려서는 우회할 수 있으므로 서버에서 막는다 — PDF·PPT와 같은 기준
  const access = await resolvePlanAccess(plan.planType, plan.id);
  if (!access.authenticated) {
    return NextResponse.json({ error: "login_required", message: "로그인 후 이용할 수 있어요." }, { status: 401 });
  }

  const entitlement = { editable: editableFor(identity), planPaid: access.paid, aiDrafts: homepageAiDraftsOpenTo(identity) };
  /* 사진 상태(쓸 수 있는가 · 동의 · 만들 자리 수) — 다시 연 화면이 'AI 사진 0장' 홈페이지에 [사진 만들기] 줄을 남길지 이 답으로 안다(따로 묻지 않는다). 꺼진 운영 기본은 언제나 false · "none" · 0 */
  /* hired — 시안을 고르기 전인데 제작을 이미 맡겼다(담당자가 만든다). 화면이 '시안 셋 고르기'로 결제한 손님을 막지 않게 한다. 주문을 못 읽으면 예전 그대로 */
  const hired = async (site: LandingSiteRecord) => Boolean(identity.userId) && needsHomepagePick(site) && await homepageMakeHired(identity.userId!, plan.id).catch(() => false);
  const photosFor = async (site: LandingSiteRecord) => ({ ...(await aiPhotosStatusFor(identity, site.draft, plan)), hired: await hired(site) });

  const linkedProjectId = await findProjectIdByPlan(plan.id, identity.hash);
  const existing = linkedProjectId ? await getLandingForProject(linkedProjectId, identity.hash) : null;
  if (existing) return NextResponse.json({ site: existing, projectId: linkedProjectId, ...entitlement, ...(await photosFor(existing)), created: false });

  // Global business metadata may describe another plan. Coach metadata lives in this plan's answers.
  const source = { planTitle: plan.title, business: {}, answers: plan.answers, contactEmail: access.email ?? "" };
  const readiness = planLandingReadiness(source);
  if (!readiness.ready) {
    return NextResponse.json(
      {
        error: "plan_incomplete",
        message: "홈페이지에 실을 내용이 아직 부족해요.",
        missing: readiness.missing,
      },
      { status: 400 },
    );
  }

  /*
   * 홈페이지 저장소는 프로젝트 단위다. 플랜당 하나의 그릇을 만들어 두고 재사용한다.
   * 홈페이지는 무료라 그릇 자체는 결제 완료 상태로 만든다(돈 드는 예전 AI 라우트는 lib/project-ai-access.ts 가 예전 구매 기록을 따로 본다).
   */
  const projectId = await ensureProjectForPlan(plan, identity);

  // 이미 만들어 둔 홈페이지가 있으면 손대지 않는다 — 편집한 내용을 계획서로 덮으면 안 된다
  const createdMeanwhile = await getLandingForProject(projectId, identity.hash);
  if (createdMeanwhile) return NextResponse.json({ site: createdMeanwhile, projectId, ...entitlement, ...(await photosFor(createdMeanwhile)), created: false });

  const draft = seedLandingSourceSnapshot(landingDraftFromPlan(source), plan.id, plan.updatedAt);
  try {
    const site = await saveLandingDraft(projectId, identity.hash, draft, { expectedUpdatedAt: null, keepPickPending: true });
    return NextResponse.json({ site, projectId, ...entitlement, ...(await photosFor(site)), created: true }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "LANDING_DRAFT_CONFLICT") {
      const site = await getLandingForProject(projectId, identity.hash);
      if (site) return NextResponse.json({ site, projectId, ...entitlement, ...(await photosFor(site)), created: false });
      throw error;
    }
    // 주소가 겹치면 사업체 이름 뒤에 짧은 꼬리를 붙여 한 번 더 시도한다
    if (error instanceof Error && error.message === "SLUG_TAKEN") {
      const suffix = Math.random().toString(36).slice(2, 6);
      let site;
      try {
        site = await saveLandingDraft(projectId, identity.hash, {
          ...draft,
          slug: `${draft.slug}-${suffix}`.slice(0, 60),
        }, { expectedUpdatedAt: null, keepPickPending: true });
      } catch (retryError) {
        if (!(retryError instanceof Error) || retryError.message !== "LANDING_DRAFT_CONFLICT") throw retryError;
        site = await getLandingForProject(projectId, identity.hash);
        if (!site) throw retryError;
        return NextResponse.json({ site, projectId, ...entitlement, ...(await photosFor(site)), created: false });
      }
      return NextResponse.json({ site, projectId, ...entitlement, ...(await photosFor(site)), created: true }, { status: 201 });
    }
    throw error;
  }
}
