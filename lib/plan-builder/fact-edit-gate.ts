/*
 * 계획서 칸의 '값 고치기'(답을 바꿔 두면 이어 쓰는 항목에 들어가는 길)를 켜도 되는지, 그리고 edit=facts 주소로 들어왔을 때 무엇을 열지.
 * 로그인한 사람의 쓴 계획서(paid)는 답을 바꿔 다시 쓰지 않는다(대표 결정 2026-11-30, 서버 paid_locked) — 그때 '직접 고치기'는 글자 편집기다.
 * 로그인했는지 아직 모르면(이용 권한 불러오는 중 · 실패) 켜지 않는다. 처음에 켜졌다가 로그인이 확인돼도 남아
 * [바꾸기]가 409 로 조용히 막혔다(손님 여정 3회차 장면 24~27).
 */
export type FactEditGateInput = { hasCoach: boolean; hasPlan: boolean; sample: boolean; paid: boolean; accessPending: boolean; accessError: boolean };

export function factEditAllowed(input: FactEditGateInput): boolean {
  return input.hasCoach && input.hasPlan && !input.sample && !input.paid && !input.accessPending && !input.accessError;
}

/** edit=facts 주소로 왔을 때: 'wait' 로그인했는지 아직 모름 · 'facts' 값 고치기 · 'text' 글자 편집기 · 'none' 아무것도 열지 않음 */
export function factEntryMode(input: FactEditGateInput): "wait" | "facts" | "text" | "none" {
  if (!input.hasPlan || input.sample) return "none";
  if (input.accessPending) return "wait";
  if (factEditAllowed(input)) return "facts";
  return input.paid ? "text" : "none";
}
