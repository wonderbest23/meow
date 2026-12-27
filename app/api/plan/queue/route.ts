import { NextResponse } from "next/server";
import { requireGuestIdentity } from "../../../../lib/api-auth";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { loadPlanState } from "../../../../lib/plan-builder/plan-server-store";
import { resolvePlanAccess } from "../../../../lib/plan-builder/access";
import { planLimitResponse, startFreePlan } from "../../../../lib/plan-builder/free-plan";
import { PLAN_BLUEPRINT } from "../../../../lib/plan-builder/blueprint";
import { pendingSectionKeys } from "../../../../lib/plan-builder/pending-sections";
import { getCloudflareContext } from "@opennextjs/cloudflare";

export const runtime = "nodejs";

/*
 * 본문 생성을 서버에 맡긴다.
 *
 * 브라우저 큐는 창을 닫으면 대기 중이던 생성이 사라졌다. 여기 걸어 두면
 * 사용자가 창을 닫아도 서버가 끝까지 만든다.
 *
 * POST — 만들 섹션들을 걸어 둔다(순서대로).
 * GET  — 이 플랜에서 아직 본문이 없는 섹션 수를 알려준다(진행 상황 표시용).
 */

/** 워크플로 바인딩 — 로컬 개발에는 없다(그때는 브라우저가 직접 만든다) */
async function workflowBinding() {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return env?.PLAN_SECTIONS_WORKFLOW ?? null;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const planId = new URL(request.url).searchParams.get("planId");
  if (!planId) return NextResponse.json({ error: "planId required" }, { status: 400 });

  const identity = await requireGuestIdentity();
  const state = await loadPlanState(identity.hash);
  const plan = state.plans.find((item) => item.id === planId);
  if (!plan) return NextResponse.json({ error: "plan not found" }, { status: 404 });

  // 답변은 했는데 본문이 아직 없는 섹션 = 서버가 만들고 있거나 만들 것(내부 저장 칸은 빼고 센다)
  const pending = pendingSectionKeys(plan);

  return NextResponse.json(
    { pending: pending.length, pendingKeys: pending, supported: (await workflowBinding()) !== null },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  const limited = await enforceRateLimit("plan-queue", request, {
    limit: 30,
    windowMs: 10 * 60_000,
    message: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
  });
  if (limited) return limited;

  const body = (await request.json().catch(() => ({}))) as {
    planId?: string;
    sections?: Array<{ chapterId?: string; sectionId?: string }>;
  };
  if (!body.planId || !Array.isArray(body.sections) || body.sections.length === 0) {
    return NextResponse.json({ error: "planId and sections required" }, { status: 400 });
  }

  const identity = await requireGuestIdentity();
  const state = await loadPlanState(identity.hash);
  const plan = state.plans.find((item) => item.id === body.planId);
  if (!plan) return NextResponse.json({ error: "plan not found" }, { status: 404 });

  const access = await resolvePlanAccess(plan.planType, plan.id);
  if (!access.authenticated) {
    return NextResponse.json({ error: "login_required", message: "로그인 후 이용할 수 있어요." }, { status: 401 });
  }

  // 계획서 틀에 있는 항목만 — 모르는 항목은 뺀다
  const known: Array<{ chapterId: string; sectionId: string }> = [];
  for (const item of body.sections.slice(0, 40)) {
    const chapter = PLAN_BLUEPRINT.find((c) => c.id === item.chapterId);
    const section = chapter?.sections.find((s) => s.id === item.sectionId);
    if (chapter && section) known.push({ chapterId: chapter.id, sectionId: section.id });
  }
  if (known.length === 0) return NextResponse.json({ error: "unknown_sections", message: "만들 항목을 찾지 못했어요. 계획서를 다시 열어 주세요." }, { status: 400 });

  // 이미 쓴 항목은 다시 쓰지 않는다 — 남은 것이 없으면 작업도 걸지 않고 오늘 몫도 쓰지 않는다(예전엔 다 쓴 계획서도 맡길 때마다 작업이 새로 떠 설계도 AI 를 불렀다)
  const allowed = known.filter((item) => !plan.sections[`${item.chapterId}/${item.sectionId}`]?.markdown);
  if (allowed.length === 0) return NextResponse.json({ started: false, supported: true, queued: 0 });

  const workflow = await workflowBinding();
  if (!workflow) {
    // 로컬 개발에는 워크플로 바인딩이 없다 — 브라우저가 직접 만들도록 알린다
    return NextResponse.json({ started: false, supported: false, queued: 0 });
  }

  // 이 계획서를 처음 쓰기 시작하면 오늘 몫을 하나 쓴다(free-plan.ts)
  const start = await startFreePlan({ userId: access.userId ?? "", ownerHash: identity.hash, planId: plan.id, paidBefore: access.paidBefore });
  if (!start.ok) return planLimitResponse(start.reason);

  /*
   * 실행 아이디를 결정적으로 만든다 — 같은 플랜으로 1분 안에 다시 오면
   * (더블클릭, 화면 재시도) 같은 아이디가 되어 새 런이 만들어지지 않는다.
   * 워크플로 아이디는 재사용이 안 되므로 분 단위 버킷을 붙여 시간이 지나면
   * 자연히 새 아이디가 된다. 그 뒤의 중복은 섹션 서비스의
   * ALREADY_GENERATED 건너뛰기가 받는다.
   */
  const bucket = Math.floor(Date.now() / 60_000).toString(36);
  const instanceId = `pb-${identity.hash.slice(0, 10)}-${plan.id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 28)}-${bucket}`;
  try {
    const run = await workflow.create({
      id: instanceId,
      params: { ownerHash: identity.hash, planId: plan.id, sections: allowed },
    });
    return NextResponse.json({ started: true, supported: true, runId: run.id, queued: allowed.length });
  } catch (error) {
    /*
     * 아이디 충돌 = 방금 같은 플랜으로 이미 시작된 런이 있다 — 그 런이 일을
     * 맡고 있으니 시작된 것으로 답한다. 다른 이유의 실패를 중복으로 오해하면
     * 안 되므로, 그 아이디의 런이 실제로 있는지 확인한 뒤에만 그렇게 답한다.
     */
    const existing = await workflow.get(instanceId).catch(() => null);
    if (existing) {
      return NextResponse.json({ started: true, supported: true, runId: instanceId, deduped: true, queued: allowed.length });
    }
    console.error("[plan-queue] workflow create 실패:", error instanceof Error ? error.message : error);
    return NextResponse.json({ started: false, supported: true, queued: 0 }, { status: 500 });
  }
}
