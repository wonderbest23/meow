/*
 * 만료된 서버 브라우저 카드의 [다시 열기](components/agent-browser-card.tsx) — 참고 앱 도움말 "카드가 만료되면 '만료됨. 다시 열어 달라고 하기'".
 * 누르면 손님 대신 이 한마디가 대화에 간다. 보내는 길은 따로 없다 — 카드가 손님 대신 말하는 기존 길(TalkCardView 의 onSay = Talk 의 send)을 쓴다.
 * 한 번만: 같은 순간 두 번 닿아도(pressOnce) · 새로 열어도 · 다른 기기에서도(reopenAsked — 대화 기록에 그 말이 이미 있으면) 다시 보내지 않는다.
 */
import type { TalkMessage } from "./protocol";

export const BROWSER_REOPEN_SAID = "브라우저를 다시 열어 줘";

/** 이 카드 뒤에 손님이 이미 다시 열어 달라고 했는가 — 카드보다 앞선 말은 세지 않는다. 되돌리기로 그 말이 지워지면 다시 누를 수 있다 */
export function reopenAsked(messages: readonly TalkMessage[], cardId: string): boolean {
  const at = messages.findIndex((message) => message.cards?.some((card) => card.id === cardId));
  return at >= 0 && messages.slice(at + 1).some((message) => message.role === "user" && message.text === BROWSER_REOPEN_SAID);
}

/** 한 번만 누른다 — 화면이 다시 그려지기 전에 손가락이 두 번 닿아도(상태는 다음 그림에야 바뀐다) run 은 한 번. blocked(이미 말함)면 부르지 않는다. 불렀으면 true */
export function pressOnce(pressed: { current: boolean }, blocked: boolean, run: () => void): boolean {
  if (pressed.current || blocked) return false;
  pressed.current = true;
  run();
  return true;
}
