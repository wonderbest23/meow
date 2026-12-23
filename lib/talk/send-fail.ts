import { TALK_FAIL_KINDS, TALK_FAIL_TABLE, type TalkFailKind } from "./fail-table";
import { TALK_MESSAGES, type TalkMessage } from "./protocol";

/*
 * 못 보낸 손님 말의 까닭 — 까닭 글(sendError)과 실패 표의 종류(sendFail)를 함께 남긴다(기기 저장본도 둘 다 지킨다 — lib/talk/storage.ts).
 * 2026-12-10 손님 대화 점검 7차 6: 하루 한도로 거절된 말이 내 설정에 갔다 오니 '연결이 끊겨 보내지 못했어요' 띠로 바뀌었다 —
 *   남는 것이 글뿐이라 다시 열 때 '맨 끝의 못 보낸 말 = 끊긴 말'로 보고 모두 재전송 줄에 넣었다.
 *   재전송 · 다시 열 때의 띠는 종류의 다음 행동으로만 정한다: auto(연결 · 서버가 잠깐 안 됨)만 저절로 다시 보내고, 나머지는 그 까닭 띠를 지킨다.
 * 순수 함수뿐(화면 · 시험 어디서 불러도 같다). 규칙 시험: scripts/rule-refused-keeps-reason.test.ts
 */
export const isTalkFailKind = (value: unknown): value is TalkFailKind => typeof value === "string" && (TALK_FAIL_KINDS as readonly string[]).includes(value);

/** 못 보낸 말에 붙일 표시 — 까닭 글 + 종류 */
export const sendMark = (line: string, kind: TalkFailKind): Pick<TalkMessage, "sendError" | "sendFail"> => ({ sendError: line, sendFail: kind });

/** 연결 때문에 못 보낸 말인가(저절로 다시 보낼 말) — 종류가 있으면 그 다음 행동으로, 종류 없는 예전 저장본은 글이 연결 띠일 때만 */
export function resendable(message: Pick<TalkMessage, "sendError" | "sendFail">): boolean {
  if (!message.sendError) return false;
  return message.sendFail ? TALK_FAIL_TABLE[message.sendFail].next === "auto" : message.sendError === TALK_MESSAGES.unsent;
}

const spoke = (message: TalkMessage) => message.role === "assistant" && Boolean(message.text.trim() || message.cards?.length);

/** 화면을 다시 열 때 — 마지막 답 뒤의 못 보낸 말 가운데 다시 보낼 것(resend)과, 거절된 말이 있으면 그 까닭 띠(band — 가장 뒤의 것) */
export function reopenSend(messages: readonly TalkMessage[]): { resend: string[]; band: string } {
  const after = messages.slice(messages.findLastIndex(spoke) + 1).filter((message) => message.role === "user" && message.sendError);
  const refused = after.filter((message) => !resendable(message));
  return { resend: after.filter(resendable).map((message) => message.id), band: refused.at(-1)?.sendError ?? "" };
}

/**
 * 띠 글이 '동의 안 함' 띠인가(실패 표의 다음 행동 consent) — 다시 열 때 그 사이 동의했으면 이 띠를 띄우지 않는다.
 * 띠의 [동의하기]로 동의하고 돌아온 손님에게 'AI에 동의하지 않아…'라고 말하지 않게(화면이 동의 상태를 한 번 읽는다 · 2026-12-22)
 */
export const consentBand = (line: string): boolean => Boolean(line) && TALK_FAIL_KINDS.some((kind) => TALK_FAIL_TABLE[kind].next === "consent" && TALK_FAIL_TABLE[kind].line === line);

/**
 * 지금 동의했나 — 이 화면에 걸린 동의 붙잡기(components/ai-consent/AiConsentHost.tsx 가 window.fetch 에 건 것 · lib/consent/ai-consent-client.ts)에게 묻는다.
 * 대화 화면에 들어올 때 읽는 동의 상태를 같이 쓴다(읽는 중이면 그 답을 기다린다) — 대화 화면이 새 서버 주소를 부르지 않는다(scripts/talk-screen.test.ts).
 * 붙잡기가 없거나 상태를 못 읽었으면 false(띠를 그대로 띄운다)
 */
export async function agreedNow(held: { enter?: unknown; agreed?: unknown } | null | undefined): Promise<boolean> {
  if (!held || typeof held.enter !== "function" || typeof held.agreed !== "function") return false;
  try { await held.enter(); } catch { /* 못 읽었으면 지금 아는 값으로 */ }
  try { return held.agreed() === true; } catch { return false; }
}
