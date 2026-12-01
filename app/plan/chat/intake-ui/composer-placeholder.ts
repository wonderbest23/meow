/*
 * 대화 입력칸의 회색 안내 글 — 상태마다 한 줄, 이 표 한 곳에서 정한다(2026-12-01 사장님).
 * 예전엔 BusinessIntake 안 세 군데(작업실 · 코치 · 그 밖)에 흩어져, 사업 방향이 정리돼 '사업계획서 만들기'가 보이는데도
 * "바꿀 내용이나 궁금한 점"처럼 지금 할 일을 말하지 않았다. 지금 상태를 사실대로 말하고 다음 할 일을 한 번 권한다.
 *
 * 규칙
 *  - 사실만: 계획서가 아직 없으면 '완성'이라고 하지 않는다(결제 전 첫 항목 · 다 안 쓴 계획서도 마찬가지).
 *  - 입력칸 안내는 한 줄(넘치면 잘린다, intake.module.css). 넓은 화면(wide)은 긴 글, 좁은 화면은 360px 입력칸(글 폭 304px)에
 *    들어가는 24자 이하의 짧은 글(narrow) — 없으면 wide 가 그 안에 들어가야 한다.
 *  - 질문 중에는 질문마다 맞는 예시(어떤 사업인지 · 업종 이름 · 보기 질문)를 그대로 쓴다 — 이 표는 그 밖의 상태를 정한다.
 */

export type ComposerState =
  | "first"            // 첫 말 전(사업 없음)
  | "next-question"    // 답을 보낸 뒤 다음 질문을 기다리는 중
  | "designing"        // 사업 방향을 정리하는 중
  | "confirm-change"   // '이렇게 바꿀게요' 카드가 떠 있다 — 바꾸기 · 그대로 두기를 눌러야 다음으로 간다(2026-12-01 사장님)
  | "replying"         // 보낸 말에 AI 가 답을 쓰는 중(방향 뒤 대화) — '계획서를 만들어 보세요'가 남아 있었다(2026-12-01 점검)
  | "confirm-rethink"  // 바꿀 값 없이 '방향 다시 정리' 카드 — 단추가 다시 정리하기 · 그대로 두기
  | "designed"         // 사업 방향 정리 끝 · 계획서 전('사업계획서 만들기' 단추가 보인다)
  | "writing"          // 계획서를 쓰는 중(보낸 말은 다 쓴 뒤에 이어서)
  | "preview"          // 결제 전 · 첫 항목만 써 본 계획서
  | "partial"          // 결제 뒤 · 아직 다 쓰지 않은 계획서
  | "done"             // 결제 뒤 · 다 쓴 계획서(다시 쓰기는 닫힘 — 궁금한 점만)
  | "done-edit"        // 다 쓴 계획서 · 대화로 바꿀 수 있는 상태(결제 전 계획서 · 예전 채팅 수정 화면)
  | "other-pane"       // PC 오른쪽에 계획서가 아닌 칸(홈페이지 등)이 보일 때
  | "homepage"         // 홈페이지 고치기 칩
  | "section"          // 계획서 한 장 고치기 칩
  | "section-text";    // 장 고치기 칩 · 문장을 직접 바꾸는 경우

export const COMPOSER_PLACEHOLDERS: Record<ComposerState, { wide: string; narrow?: string }> = {
  first: { wide: "예: 퇴근길에 들르는 동네 반찬가게를 하고 싶어요", narrow: "예: 동네 반찬가게를 하고 싶어요" },
  "next-question": { wide: "다음 질문을 준비하고 있어요" },
  designing: { wide: "사업 방향을 정리하고 있어요. 궁금한 점은 정리가 끝난 뒤에 물어보세요", narrow: "사업 방향을 정리하고 있어요" },
  "confirm-change": { wide: "아래에서 '바꾸기'나 '그대로 두기'를 눌러 다음 단계로 넘어가 주세요", narrow: "아래 바꾸기·그대로 두기를 눌러 주세요" },
  replying: { wide: "답을 정리하고 있어요. 잠시만 기다려 주세요", narrow: "답을 정리하고 있어요" },
  "confirm-rethink": { wide: "아래에서 '다시 정리하기'나 '그대로 두기'를 눌러 다음 단계로 넘어가 주세요", narrow: "아래 단추 중 하나를 눌러 주세요" },
  designed: { wide: "사업 방향이 정리됐어요! 버튼을 눌러 사업계획서를 만들어 보세요 · 궁금한 점도 물어보세요", narrow: "방향이 정리됐어요! 계획서를 만들어 보세요" },
  writing: { wide: "계획서를 쓰는 동안은 잠시 멈춰요" },
  preview: { wide: "첫 항목을 써 봤어요! 바꿀 내용이나 궁금한 점을 적어 주세요", narrow: "바꿀 내용이나 궁금한 점을 적어 주세요" },
  partial: { wide: "남은 항목은 이어서 써요. 궁금한 점을 물어보세요", narrow: "궁금한 점을 물어보세요" },
  done: { wide: "사업계획서가 완성됐어요! 궁금한 점을 물어보세요", narrow: "계획서가 완성됐어요! 궁금한 점을 물어보세요" },
  "done-edit": { wide: "사업계획서가 나왔어요! 바꿀 내용이나 궁금한 점을 적어 주세요", narrow: "바꿀 내용이나 궁금한 점을 적어 주세요" },
  "other-pane": { wide: "궁금한 점을 적어 주세요" },
  homepage: { wide: "바꿀 글 (예: 제목 짧게)" },
  section: { wide: "예: 가격을 9,000원으로" },
  "section-text": { wide: "바꿀 내용을 적어 주세요" },
};

export function composerPlaceholder(state: ComposerState, wide: boolean): string {
  const entry = COMPOSER_PLACEHOLDERS[state];
  return wide ? entry.wide : entry.narrow ?? entry.wide;
}

/**
 * 질문이 없는 차례의 상태 — 사업 · 계획서 · 결제 상태로 고른다. 질문 중이면 null(질문마다 맞는 예시를 쓴다).
 * documents: 계획서 항목이 하나라도 있다 · missing: 아직 안 쓴 항목 수 · paid/unpaid: 이 사업의 결제 여부를 안다
 */
export function composerState(input: {
  hasPlan: boolean; question: boolean; waitingQuestion: boolean;
  designing: boolean; directionShown: boolean;
  writing: boolean; documents: boolean; missing: number; paid: boolean; unpaid: boolean;
  planPane: boolean; editable: boolean;
  /** '이렇게 바꿀게요'(바꾸기 · 그대로 두기) 카드가 답을 기다린다 — 방향 정리 끝 · 계획서 뒤 어느 쪽이든 이것이 먼저 */
  confirming?: boolean;
  /** 그 카드가 바꿀 값 없이 '방향 다시 정리'만 묻는다(단추: 다시 정리하기 · 그대로 두기) — 안내 글의 단추 이름을 카드와 같게 */
  rethinkOnly?: boolean;
  /** 보낸 말에 AI 가 답을 쓰는 중 */
  replying?: boolean;
}): ComposerState | null {
  if (!input.hasPlan) return "first";
  if (input.writing) return "writing";
  if (input.replying) return "replying";
  if (input.confirming) return input.rethinkOnly ? "confirm-rethink" : "confirm-change";
  if (input.waitingQuestion) return "next-question";
  if (input.question) return null;
  if (input.designing) return "designing";
  if (input.documents) {
    if (!input.planPane) return "other-pane";
    if (input.unpaid) return "preview";
    if (input.missing > 0) return input.paid ? "partial" : "preview";
    return input.editable ? "done-edit" : "done";
  }
  if (input.directionShown) return "designed";
  return null;
}
