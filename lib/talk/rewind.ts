import type { TalkMessage } from "./protocol";

/*
 * 대화 되돌리기 — 손님 말 하나를 골라 그 말 뒤의 대화를 지운다(이 기기에 적어 둔 대화에서). 고른 말은 남는다.
 * 근거(참고 앱 명세 05 · 01 [확인]): rewind_conversation(방, 말 번호) → 그 말 뒤의 메시지를 숨긴다(rewind_floor_seq) · 긴 누름 메뉴에서 · 확인 화면을 거친다.
 * 서버 작업은 멈추지 않는다 — 지워지는 말 안에 일 카드가 있으면 확인 문구에 그 사실을 넣는다(작업을 없는 일처럼 보이게 하지 않는다).
 * 결과 차례(숨은 말)는 고를 수 없다. 규칙 시험: scripts/talk-send.test.ts
 */
/** 확인창 제목(가운데 창 — 참고 앱 실측 3-8) · 본문은 confirm */
export const REWIND_TITLE = "여기로 되돌릴까요?";
/** 확인창 본문의 기본 줄 — 그 말 뒤에 아직 대화가 없어도 같은 창(참고 앱 실측 3-7 · 3-8: 손님 말에는 늘 되돌리기) */
export const REWIND_BODY = "이 말 뒤의 대화가 지워져요.";
export type Rewind = { kept: TalkMessage[]; dropped: number; work: boolean; confirm: string };

export function rewindTo(messages: TalkMessage[], id: string): Rewind | null {
  const index = messages.findIndex((message) => message.id === id);
  const target = messages[index];
  if (!target || target.role !== "user" || target.report) return null;
  const after = messages.slice(index + 1);
  if (!after.length) return null;
  const work = after.some((message) => message.cards?.some((card) => (card.kind === "work" && card.runId) || card.kind === "task"));
  const confirm = `${REWIND_BODY}${work ? " 시작한 일은 되돌려지지 않고 서버에서 계속돼요." : ""}`;
  return { kept: messages.slice(0, index + 1), dropped: after.length, work, confirm };
}
