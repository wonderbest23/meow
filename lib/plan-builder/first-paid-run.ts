/*
 * 결제한 사업계획서는 AI로 다시 쓰지 않는다(대표 결정 2026-11-30: "수정 자체를 없애자 … 직접 고치기는 남기자").
 * 예외는 하나 — 결제 전에 미리 써 본 첫 항목이 그 뒤(결제 전) 고친 답과 안 맞으면, 결제 뒤 첫 작성에서 함께 맞춰 쓴다.
 * 그 작업은 __coach_generation 에 free:true 로 표시된다(예전 '무료 반영' 표시와 같은 칸 — 예전 기록도 그대로 읽힌다).
 */
export function rewriteAllowed(generation: unknown, revision: number): boolean {
  if (!generation || typeof generation !== "object") return false;
  const value = generation as { free?: unknown; revision?: unknown };
  return value.free === true && value.revision === revision;
}

/** 결제 뒤 답이 고정되는 대화 명령 — 사업 정보(답 · 방향 · 메모 읽기)를 바꾸는 것. 질문(help) · 이름 · 메모 저장은 그대로 된다 */
export const PAID_LOCKED_ACTIONS: ReadonlySet<string> = new Set(["answer", "message", "confirm-extraction", "extract", "extract-pending", "design", "ideas", "structure", "resources", "edit", "edit-apply", "depth", "understand", "read", "start-option"]);
export const PAID_LOCKED_MESSAGE = "결제한 사업계획서는 답을 바꾸지 않아요. 글은 계획서에서 직접 고칠 수 있어요";

/**
 * 결제 뒤 작성이 시작됐는지 — 이때부터 답이 고정된다(결제 전 '제가 정한 값' 확인이 바꾸는 마지막 때).
 * 결제는 했지만 아직 작성을 시작하지 않은 사업(예: 대화를 마치기 전에 묶음을 산 경우)은 답을 마저 채울 수 있게 잠그지 않는다.
 * 결제 여부는 이 함수가 보지 않는다 — 부르는 쪽이 결제를 확인한 뒤에만 잠근다.
 */
export function paidWritingStarted(plan: { answers: Record<string, unknown>; sections: Record<string, { markdown?: string } | undefined> }, previewCount: number): boolean {
  const generation = plan.answers.__coach_generation as { paid?: unknown } | undefined;
  if (generation && generation.paid === true) return true;
  return Object.values(plan.sections).filter(section => section?.markdown).length > previewCount;
}
