import { getProject } from "../project-repository";

/*
 * 사업계획서로 만든 홈페이지의 수정·공개 권한.
 *
 * 2026-12-05 가격 개편부터 홈페이지는 무료다 — 로그인한 주인(그 사업이 내 목록에 있는 사람)이면 고치고 공개할 수 있다.
 * 돈이 드는 AI 채우기는 손님 한 사람당 하루 횟수로 묶는다(HOMEPAGE_AI_FILL_DAILY_LIMIT, ai-fill 라우트).
 * 화면에서 버튼을 숨기는 것만으로는 API를 직접 부르면 뚫리므로, 저장·공개 라우트가 모두 이 함수를 거친다.
 */

export type LandingEditReason = "ok" | "login_required" | "not_found";

export async function checkLandingEditAccess(
  projectId: string,
  guestTokenHash: string,
  userId: string | null,
  email?: string | null,
  loadProject: typeof getProject = getProject,
): Promise<LandingEditReason> {
  const project = await loadProject(projectId, guestTokenHash);
  if (!project) return "not_found";

  const opportunity = (project.opportunity ?? {}) as { source?: string; planId?: string };
  // 사업계획서에서 만든 홈페이지가 아니면(옛 진단 흐름) 기존 권한 규칙을 그대로 둔다
  if (opportunity.source !== "plan-builder") return "ok";
  void email; // 예전엔 운영자 미리보기 계정만 결제 없이 열었다 — 이제 모두 무료라 따로 보지 않는다
  if (!userId) return "login_required";
  if (!opportunity.planId) return "not_found";
  return "ok";
}

export function landingEditErrorResponse(reason: Exclude<LandingEditReason, "ok">) {
  if (reason === "not_found") {
    return { status: 404, body: { error: { code: "PROJECT_NOT_FOUND", message: "홈페이지를 찾지 못했어요." } } };
  }
  return { status: 401, body: { error: { code: "LOGIN_REQUIRED", message: "로그인한 뒤 이용할 수 있어요." } } };
}
