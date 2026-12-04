import type { TransferResult } from "./transfer-flow";

/*
 * 휴대폰 금고 줄 · 설정 시트 · 옮기기 카드의 글(화면 components/phone-vault-sheet.tsx). 시험: scripts/phone-vault-transfer.test.ts
 * 대입: 23 문서 C-8(옮기기 문구 — 참고 앱 이름은 오늘창업으로) · C-11(설정 시트). 허락 기간 1 · 3 · 7 · 14 · 30일은 명세 06 7-1.
 */
export const VAULT_DAYS = [1, 3, 7, 14, 30] as const;
export const RESET_WARNING = "새 열쇠를 만들면 저장된 연결을 다시 하셔야 해요. 오늘창업도 되살릴 수 없어요.";
export const TRANSFER_TEXT = {
  approveTitle: "새 기기를 승인할까요?",
  approveBody: "지금 직접 설정하고 있는 내 휴대폰일 때만 승인해 주세요.",
  waitTitle: "다른 기기에서 승인해 주세요",
  waitBody: "키가 있는 기기에서 오늘창업을 열고 이 요청을 승인해 주세요.",
  codeTitle: "6자리 코드",
  codeBody: "다른 기기 화면에 6자리 코드가 보여요.",
  typeBody: "다른 기기에 표시된 코드를 입력하세요",
  warn: "이 코드는 누구에게도 알리지 마세요. 오늘창업은 이 코드를 묻지 않아요.",
  receiving: "키를 받는 중이에요",
  ready: "암호화 키가 준비됐어요",
  shared: "키를 공유했어요",
  searching: "열쇠를 찾고 있어요 · 몇 분 걸릴 수 있어요",
} as const;
export const TRANSFER_FAIL: Record<Exclude<TransferResult, "done">, string> = {
  failed: "코드가 맞지 않았어요",
  expired: "요청이 만료됐어요",
  declined: "다른 기기에서 거절했어요",
  cancelled: "요청이 취소됐어요",
  taken: "키를 받지 못했어요",
};
const until = (iso: string | null) => { if (!iso) return ""; const at = new Date(iso); return Number.isNaN(at.getTime()) ? "" : `${at.getMonth() + 1}월 ${at.getDate()}일까지`; };
export const lastUsed = (iso: string | null) => { if (!iso) return "쓴 적 없음"; const at = new Date(iso); return Number.isNaN(at.getTime()) ? "" : `마지막 사용 ${at.getMonth() + 1}월 ${at.getDate()}일`; };

/** 맨 위 줄 글 — 세 상태 */
export function vaultLine(status: { line: "on" | "off" | "server"; notAfter: string | null }): string {
  if (status.line === "server") return "서버 금고 사용 중";
  if (status.line === "off") return "휴대폰 금고 꺼짐";
  return `휴대폰 금고 켜짐${until(status.notAfter) ? ` · ${until(status.notAfter)}` : ""}`;
}

