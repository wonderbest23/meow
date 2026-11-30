import { chaptersForType } from "./blueprint";
import { coachDocumentRevision, readCoach } from "./coach";
import { isCoachJobActive, readCoachJob } from "./coach-job-types";
import type { Plan } from "./plan-store";
import { launchSteps, launchStatus, readLaunch } from "./business-launch";
import { STUDIO_REDIRECT, studioEntryHref } from "./studio";

export const ACTION_KEY = "__business_next_action";

export function chatEntryIntent(query: URLSearchParams): "new" | "resume" {
  return !query.get("planId") && (query.get("new") === "1" || !!query.get("prompt")) ? "new" : "resume";
}

export function planningListPlans(plans: Plan[]) {
  return plans.filter(plan => !!readCoach(plan.answers) || !!readCoachJob(plan.answers))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function businessHubState(plan: Plan, runStatus?: string | null) {
  const coach = readCoach(plan.answers);
  const job = readCoachJob(plan.answers);
  const keys = chaptersForType(plan.planType).flatMap(chapter => chapter.sections.map(section => `${chapter.id}/${section.id}`));
  const documents = keys.filter(key => !!plan.sections[key]?.markdown?.trim() || !!plan.sections[key]?.html?.trim());
  const revision = coach ? coachDocumentRevision(coach) : null;
  const stale = !!coach && documents.some(key => plan.sections[key].coachRevision !== revision);
  const complete = keys.length > 0 && documents.length === keys.length;
  const generation = plan.answers.__coach_generation;
  const running = !!generation?.runId && ["queued", "running", "waiting"].includes(runStatus ?? "");
  /*
   * '사업안 준비됨'은 사업안(design)이 실제로 만들어졌을 때만 — coach.ready 는 질문 3~4개만 답해도 켜져서,
   * 14개 중 몇 개만 답한 사업이 목록에서 '사업안 준비됨'으로 보였다(내 정보 화면은 '진행 중' — 점검 2026-10-22).
   */
  let status = coach?.ready && coach.design ? "사업안 준비됨" : coach ? "대화 중" : "작성 중";
  if (documents.length) status = complete ? "문서 완성" : "자료 일부 준비됨";
  if (stale) status = "수정 내용 반영 필요";
  if (running) status = "문서 제작 중";
  if (isCoachJobActive(job)) status = "답변 준비 중";
  if (job?.status === "failed" || ["errored", "terminated"].includes(runStatus ?? "")) status = "다시 확인 필요";
  return { coach, job, keys, documents, revision, stale, complete, status, statusTone: HUB_STATUS_TONE[status] ?? "info", running };
}

/** 사업 상태 배지 색조(components/status-badge) — 끝남은 초록, 진행은 파랑, 반영할 것은 노랑, 실패는 빨강 */
const HUB_STATUS_TONE: Record<string, "success" | "info" | "warning" | "danger"> = { "사업안 준비됨": "success", "문서 완성": "success", "수정 내용 반영 필요": "warning", "다시 확인 필요": "danger" };

export function actionStatus(plan: Plan, action: string) {
  const record = plan.answers[ACTION_KEY];
  const coach = readCoach(plan.answers);
  if (!coach || record?.revision !== coachDocumentRevision(coach) || record?.action !== action) return "pending";
  return record.status === "done" || record.status === "skipped" ? record.status : "pending";
}

export function workspaceHref(id: string) { return `/plan/workspace?planId=${encodeURIComponent(id)}`; }
export function documentHref(id: string) { return `/plan/document?planId=${encodeURIComponent(id)}`; }
/**
 * 내 사업에서 누르면 — 완성된 계획서가 있으면 문서부터, 아니면 대화로. 대화 없이 쓴 예전 사업은 쓴 문서가 있으면 문서, 없으면 예전 작업 공간.
 * 사업안만 만들고 계획서를 아직 안 썼으면 '사업 시작' 대화 세트(guide=design-ready, journey-guides.ts)를 싣는다.
 */
export function businessEntryHref(plan: Plan) {
  const hub = businessHubState(plan);
  if (hub.complete) return documentHref(plan.id);
  if (hub.coach?.design && !hub.documents.length) return `${businessChatHref(plan.id)}&guide=design-ready`;
  if (readCoach(plan.answers) || readCoachJob(plan.answers)) return businessChatHref(plan.id);
  return hub.documents.length ? documentHref(plan.id) : workspaceHref(plan.id);
}

/** 목록에서 사업을 눌렀을 때 갈 곳 — 작업실이 켜져 있으면 작업실 주소로(내 사업 목록·상담 창 공용) */
export function planOpenHref(plan: Plan) {
  const href = businessEntryHref(plan);
  return (STUDIO_REDIRECT && studioEntryHref(href)) || href;
}
export function shouldResumeBusinessChat(plan: Plan): boolean {
  const { coach, job, documents } = businessHubState(plan);
  // Existing results remain accessible even after later edits make them stale.
  if (documents.length || coach?.design) return false;
  if (!coach) return !!job;
  const intake = plan.answers.__business_intake?.state as { version?: number } | undefined;
  // Intake ready means a business was selected, not that a business design exists.
  return intake?.version === 1 || !coach.ready;
}
export function businessNextStep(plan: Plan) {
  const state = readLaunch(plan);
  const step = launchSteps(plan, state).find(item => ["pending", "review"].includes(launchStatus(state, item)));
  /* 다음 할 일이 사업자등록이면 그 단계를 펼치고 '사업자등록' 대화 세트를 싣는다(journey-guides.ts — 서로 부르지 않게 주소만 같게 쓴다) */
  const guide = state.configured && step?.id === "registration" ? "&step=registration&guide=registration" : "";
  return { title: !state.configured ? "내 사업의 시작 순서 정하기" : step?.title ?? "준비 기록 확인하기", href: `${workspaceHref(plan.id)}&tab=launch${guide}`, step: state.configured ? step?.id ?? null : null };
}
export function businessChatHref(id: string, prompt?: string) {
  const query = new URLSearchParams({ planId: id });
  if (prompt) query.set("prompt", prompt);
  return `/plan/chat?${query}`;
}

/** 사업 카드의 단계 — 대화 중 · 계획서 · 홈페이지 · 유지보수(공개했고 실적 기록이 있음) */
export type PlanStage = "chat" | "plan" | "homepage" | "operations";
/** 지금 진행 중인 일(만드는 중 · 다시 확인 필요 등)은 그 말을 그대로, 아니면 단계 이름 */
const BUSY_STATUS = ["수정 내용 반영 필요", "문서 제작 중", "답변 준비 중", "다시 확인 필요"];
/**
 * 사업 하나의 단계 이름 — 내 사업 목록 · 내 계정 · 어디서 보든 이 함수 하나로 정한다.
 * 예전엔 목록은 '유지보수', 내 계정은 '문서 완성'으로 같은 사업을 다르게 불렀다(손님 여정 2026-11-30 2회차 장면 75 · 76).
 * homepage 는 공개 상태(모르면 null), recorded 는 실적 기록이 하나라도 있는지.
 */
export function planStage(hub: Pick<ReturnType<typeof businessHubState>, "status" | "statusTone" | "complete" | "documents">, homepage: "none" | "draft" | "published" | null, recorded: boolean): { stage: PlanStage; label: string; tone: "success" | "info" | "warning" | "danger" | "neutral" } {
  const stage: PlanStage = homepage === "published" && recorded ? "operations" : homepage === "published" || homepage === "draft" ? "homepage" : hub.documents.length > 0 ? "plan" : "chat";
  if (BUSY_STATUS.includes(hub.status)) return { stage, label: hub.status, tone: hub.statusTone };
  if (stage === "operations") return { stage, label: "유지보수", tone: "success" };
  if (stage === "homepage") return { stage, label: homepage === "published" ? "홈페이지 공개 중" : "홈페이지 공개 전", tone: homepage === "published" ? "success" : "neutral" };
  return { stage, label: hub.complete ? "계획서 완성" : hub.status, tone: hub.statusTone };
}
