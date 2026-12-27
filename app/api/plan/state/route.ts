import { NextResponse } from "next/server";
import { requireGuestIdentity } from "../../../../lib/api-auth";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { readPlanQuarantine } from "../../../../lib/plan-builder/quarantine.server";
import { planAccountLinkingEnabled, planOwnerKey } from "../../../../lib/plan-builder/account-linking";
import { hiddenBefore } from "../../../../lib/visibility/hidden-before";
import { loadPlanState, loadRawPlanState, savePlanState, deletePlanById, normalizeState, preserveServerCoachRecords, type ServerPlanState, loadDeletedPlanIds } from "../../../../lib/plan-builder/plan-server-store";
import { retireFreePlan } from "../../../../lib/plan-builder/free-plan";
import { deletePlanHomepage } from "../../../../lib/plan-builder/plan-homepage-cleanup";

export const runtime = "nodejs";

// 플랜 빌더 상태 저장/조회 — 소유권은 guest identity(owner_hash).
// 구조: 사업 1개 + 플랜 여러 개.

export async function GET() {
  const identity = await requireGuestIdentity();
  const state = await loadPlanState(identity.hash);
  const quarantine = await readPlanQuarantine(identity.hash);
  // 지운 사업 번호 — 다른 기기에 남은 옛 사본을 화면이 지우게(읽지 못하면 빈 목록: 지우지 않을 뿐 해는 없다)
  const deletedPlanIds = await loadDeletedPlanIds(identity.hash).catch(() => [] as string[]);
  // 클라이언트가 로그아웃·세션 만료를 감지해 로컬 캐시를 비울 수 있게 인증 여부를 함께 준다
  // accountKey: 로그인한 계정의 캐시 구분값(자격 증명이 아님) — 계정 연결 기능이 꺼져 있어도 준다.
  // 로그아웃 없이 다른 계정으로 로그인했을 때 이전 계정의 기기 저장본을 새 계정에 올리지 않게 화면이 비교한다.
  // hiddenBefore: 기준 시각(HIDE_BEFORE)이 켜져 있을 때만 — 화면이 기기 저장본을 같은 기준으로 거른다(꺼져 있으면 칸도 없다 = 지금과 같다)
  const cut = hiddenBefore();
  return NextResponse.json({ ...state, deletedPlanIds, quarantine, ...(cut ? { hiddenBefore: cut.toISOString() } : {}), authenticated: identity.userId !== null, ...(identity.userId !== null ? { accountKey: planOwnerKey(identity.hash) } : {}), ...(planAccountLinkingEnabled() ? { ownerKey: planOwnerKey(identity.hash) } : {}) }, { headers: { "Cache-Control": "private, no-store" } });
}

function ownerConflict(ownerHash: string, expected: unknown) {
  if (planAccountLinkingEnabled() && expected !== planOwnerKey(ownerHash)) {
    return ownerChangedResponse();
  }
  return null;
}

function ownerChangedResponse() {
  return NextResponse.json({ error: { code: "PLAN_OWNER_CHANGED", message: "로그인 상태가 바뀌었어요. 현재 계정의 사업을 다시 불러와 주세요." } }, { status: 409 });
}

async function saveFromRequest(request: Request) {
  const limited = await enforceRateLimit("plan-state-save", request, { limit: 60, windowMs: 60_000 });
  if (limited) return limited;

  const identity = await requireGuestIdentity();
  const body = (await request.json().catch(() => null)) as (Partial<ServerPlanState> & { ownerKey?: string }) | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }
  const conflict = ownerConflict(identity.hash, body.ownerKey);
  if (conflict) return conflict;

  // 원본으로 — 걸러진 것으로 작업 기록 칸을 지키면 옛 탭이 보낸 숨긴 사업의 기록 칸이 지워질 수 있다(숨긴 사업은 savePlanState 가 뺀다)
  const stored = await loadRawPlanState(identity.hash);
  try {
    await savePlanState(identity.hash, preserveServerCoachRecords(normalizeState(body), stored));
  } catch (error) {
    if (error instanceof Error && error.message === "PLAN_OWNER_CHANGED") return ownerChangedResponse();
    if (error instanceof Error && error.message === "PLAN_QUARANTINED") return NextResponse.json({ error: { code: "PLAN_QUARANTINED", message: "일부 이전 자료는 귀속 확인 중이에요. 원본은 보관되며 새 자료는 계속 사용할 수 있어요." } }, { status: 409 });
    throw error;
  }
  return NextResponse.json({ ok: true });
}

export async function PUT(request: Request) {
  return saveFromRequest(request);
}

/*
 * 화면을 떠날 때의 마지막 저장은 navigator.sendBeacon으로 온다.
 * beacon은 POST로만 보낼 수 있어서(메서드를 고를 수 없다) 같은 처리를
 * POST에도 열어 둔다. 없으면 405로 조용히 버려진다 —
 * 정작 가장 중요한 '나가기 직전 저장'이 실패한다.
 */
export async function POST(request: Request) {
  return saveFromRequest(request);
}

export async function DELETE(request: Request) {
  const limited = await enforceRateLimit("plan-state-save", request, { limit: 60, windowMs: 60_000 });
  if (limited) return limited;
  const identity = await requireGuestIdentity();
  const conflict = ownerConflict(identity.hash, new URL(request.url).searchParams.get("ownerKey"));
  if (conflict) return conflict;
  const planId = new URL(request.url).searchParams.get("planId");
  if (!planId) return NextResponse.json({ error: "planId required" }, { status: 400 });
  try {
    // 지운 계획서 번호를 되살려 무료 몫 없이 다시 쓰지 못하게, 지우기 바로 앞에 표시한다. 표시하지 못하면 지우지 않는다(화면이 다시 지운다)
    await deletePlanById(identity.hash, planId, async () => { if (identity.userId) await retireFreePlan({ userId: identity.userId, planId }); });
    // 그 사업으로 만든 홈페이지(공개 사이트·문의·도메인 연결)도 함께 — 화면이 '함께 삭제'를 약속한다
    await deletePlanHomepage(identity.hash, planId).catch(error => console.error("[plan-delete] homepage cleanup failed", planId, error));
  } catch (error) {
    if (error instanceof Error && error.message === "PLAN_OWNER_CHANGED") return ownerChangedResponse();
    if (error instanceof Error && error.message === "PLAN_QUARANTINED") return NextResponse.json({ error: { code: "PLAN_QUARANTINED", message: "귀속 확인 중인 자료는 변경하거나 삭제할 수 없어요." } }, { status: 409 });
    throw error;
  }
  return NextResponse.json({ ok: true });
}
