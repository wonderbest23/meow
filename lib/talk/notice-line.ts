/*
 * 알림 줄 — 도구가 말 먼저 줄(turn.say · lib/talk/engine.ts speakIfSilent)에 쓰는 줄 가운데 '도구가 한 일을 알리기만 하는 줄'.
 * 지금은 저장 도구(save_facts)의 줄 셋: "적어 뒀어요." · "그 부분은 제가 정해 둘게요." · 첫 사업의 "말씀하신 내용은 적어 뒀어요. 나머지는 제가 먼저 정해 둘게요."
 *
 * 2026-12-22 실제 AI 확인(지금 운영과 같은 지침): 저장된 반찬가게 손님 "모아 둔 돈이 2천만 원뿐인데 이걸로 가게를 열어도 될까요" → 답 "적어 뒀어요." 한 줄 + 칩만.
 *   엔진의 '답 없는 차례'가 도구가 쓴 한 줄을 종류를 가리지 않고 '보인 것 있음'으로 쳐서, 손님 물음에 대한 글이 한 글자도 없이 차례가 닫혔다.
 * 규칙: 알림 줄만 있는 차례는 답한 차례가 아니다 — 엔진이 닫기 전에 AI 를 한 번 더 불러 손님 말에 답하게 한다. 끝내 글이 없으면 예전처럼 이 줄을 보인다(빈 화면보다 낫다).
 *   도구가 쓰는 다른 줄(카드의 한 줄 · 코드가 쓴 답 줄 — '… 아직 준비하고 있어요.' · '알겠어요.' …)은 예전 그대로 답이다.
 *   알림인지는 줄의 글자가 아니라 쓴 도구가 정한다(sayNotice) — 엔진은 문장을 읽지 않는다. 손님 말이 물음인지도 가리지 않는다.
 * 규칙 시험: scripts/rule-save-notice-not-answer.test.ts
 */
type NoticeTurn = { say: string[]; notices?: string[] };

/** 말 먼저 줄에 알림 줄을 쓴다 — 보이는 줄(say)은 예전 그대로, 알림이라는 표시(notices)만 더한다 */
export function sayNotice(turn: NoticeTurn | undefined, line: string): void {
  if (!turn) return;
  turn.say.push(line);
  if (line.trim()) (turn.notices ??= []).push(line);
}

/** 이 차례에 도구가 쓴 알림 줄이 있는가 */
export const hasNotice = (turn: NoticeTurn): boolean => Boolean(turn.notices?.length);

/** 이 차례에 도구가 쓴 줄 가운데 알림이 아닌 줄(카드의 한 줄 · 코드가 쓴 답 줄)이 있는가 — 있으면 답한 차례 */
export const toolAnswered = (turn: NoticeTurn): boolean => turn.say.some((line) => Boolean(line?.trim()) && !(turn.notices ?? []).includes(line));
