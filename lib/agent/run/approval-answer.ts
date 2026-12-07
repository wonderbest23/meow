/*
 * 승인 카드 단추를 눌렀을 때의 순서 — 화면 부품(components/agent-approval-card.tsx)이 그대로 부른다. React 를 쓰지 않아 시험이 바로 돈다(scripts/approval-answer-flow.test.ts).
 *   1) 누르는 순간 '답함' 모양(고른 단추 ✓ · 둘 다 잠김) — 서버 답을 기다리지 않는다
 *   2) 서버가 받았으면 부르는 쪽에 알린다(대화 기록에 남기고 손님 말풍선을 더한다)
 *   3) 서버가 받지 못했거나 연결이 끊겼으면 '아직 답하지 않음'으로 되돌리고 까닭 한 줄. 저절로 다시 보내지 않는다(손님이 다시 누른다)
 *   이미 답한 카드 · 답을 받을 곳이 없는 카드(대화 기록)는 아무것도 하지 않는다. 한 번 누른 뒤 서버 답이 오기 전 두 번째 누름도 버린다
 */
export type ApprovalChoice = "approve" | "decline";
export type ApprovalAnswer = { ok: true } | { ok: false; why: string };
export const APPROVAL_SEND_FAILED = "연결이 고르지 않아 답을 전하지 못했어요. 다시 눌러 주세요.";

export async function answerApproval(choice: ApprovalChoice, card: {
  chosen: ApprovalChoice | null;
  send?: (choice: ApprovalChoice) => Promise<ApprovalAnswer>;
  show: (choice: ApprovalChoice | null) => void;
  why: (text: string) => void;
  done?: (choice: ApprovalChoice) => void;
}): Promise<ApprovalAnswer | null> {
  if (card.chosen || !card.send) return null;
  card.show(choice); card.why("");
  const result = await card.send(choice).catch((): ApprovalAnswer => ({ ok: false, why: APPROVAL_SEND_FAILED }));
  if (!result.ok) { card.show(null); card.why(result.why || APPROVAL_SEND_FAILED); return result; }
  card.done?.(choice);
  return result;
}
