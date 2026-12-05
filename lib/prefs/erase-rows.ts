/*
 * 내 설정 › 개인정보 · 보안 묶음의 '지우기' 줄 — 줄마다 확인 창 문구 · 부르는 길 · 이 기기에서 함께 지울 것을 한곳에 둔다.
 * 자리 · 모양을 정한 순서(agent-rules ★):
 *   1) 실측 — 참고 앱 설정의 줄 모양(아이콘 + 이름, 실측 2-7)과 되돌리기 확인 창(가운데 316 · r33 · 제목 20 굵게 · 본문 16 #666 · 단추 45 알약 #F0F0F0 사이 8 · 지우는 쪽 빨강, 실측 3-8)
 *   2) 앱 코드 — 참고 앱은 '사업 데이터 초기화'(reset_account_data · api/account/reset)를 탈퇴(delete_account)와 따로 둔다 → 회원 탈퇴 줄 바로 아래 같은 묶음
 *   3) 대입 — 우리 '회원 탈퇴' 확인 흐름(지우기 전 한 번 묻고, 되돌릴 수 없다고 말한다)
 * 스위치: 운영자이거나 ERASE_ROWS_ENABLED="1" 이고, 그 기능이 켜져 있을 때만 줄이 보인다(GET /api/account/erase-options). 꺼져 있으면 줄 자체가 없다.
 * 규칙 시험: scripts/erase-rows.test.ts · 화면 규칙 scripts/ui-rules.d/erase-rows.mjs
 */
export const ERASE_ROWS_ENV = "ERASE_ROWS_ENABLED";
export const ERASE_OPTIONS_PATH = "/api/account/erase-options";

export type EraseKind = "talk" | "offers";
export interface EraseRow {
  kind: EraseKind;
  id: string;
  label: string;
  /** 확인 창 */
  title: string;
  body: string;
  yes: string;
  /** 지우는 길(같은 계정 안에서만) */
  url: string;
  /** 지운 뒤 줄 자리에 잠깐 보이는 말 */
  done: string;
  /** 이 기기에서도 지울 것(서버만 지우면 다음 열 때 기기 기록을 다시 올린다) */
  local: "talk" | null;
}

export const ERASE_ROWS: readonly EraseRow[] = [
  { kind: "talk", id: "erase-talk", label: "대화 기록 지우기", title: "대화 기록을 모두 지울까요?", body: "모든 사업의 대화가 이 기기와 서버에서 지워져요. 되돌릴 수 없어요.", yes: "지우기", url: "/api/talk/history?all=1", done: "대화 기록을 지웠어요", local: "talk" },
  { kind: "offers", id: "erase-offers", label: "지난 제안 지우기", title: "지난 제안을 지울까요?", body: "오늘 전에 받은 제안이 모두 지워져요. 되돌릴 수 없어요.", yes: "지우기", url: "/api/talk/offers", done: "지난 제안을 지웠어요", local: null },
];

/** 줄을 보일지 — 운영자이거나 스위치가 켜져 있고, 그 기능이 켜져 있을 때만. 지난 제안은 제안 API 의 문(운영자만)과 같다 */
export function eraseOptions(input: { operator: boolean; switchOn: boolean; history: boolean; suggest: boolean }): Record<EraseKind, boolean> {
  const open = input.operator || input.switchOn;
  return { talk: open && input.history, offers: open && input.operator && input.suggest };
}

export const ERASE_CANCEL = "취소";
export const ERASE_FAILED = "지금은 지우지 못했어요. 잠시 후 다시 해 주세요.";
