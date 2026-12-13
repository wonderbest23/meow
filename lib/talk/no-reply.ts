import type { TalkMessage } from "./protocol";

/*
 * 할 말이 없는 차례는 화면에도 기록에도 아무것도 남기지 않는다 — 판별은 여기 한 곳.
 * 2026-12-07 운영: 줄 섰다 다시 보낸 차례에 AI 가 "아무 말도 쓰지 말라"는 뜻을 글자로 옮겨 "(답장 없음)" 말풍선이 '2초 동안 생각함' 아래 그대로 보였다.
 *   구조  조용히 넘기는 차례(같은 말 quiet · 말없이 줄만 세운 차례)는 도구 결과가 silent 를 달고, 엔진이 그 걸음의 AI 글을 거두고 차례를 닫는다(lib/talk/engine.ts).
 *         지침도 AI 에게 '쓰지 말라'고 부탁하지 않는다 — 같은 말은 start_work 로 보내 코드가 조용히 닫는다(lib/talk/stop.ts runningWorkState)
 *   그물  그래도 새어 나온 '말 없음' 자리표시 글 · 빈 글뿐인 답은 확정 답에서 비우고(엔진) · 기록에 생각 덩어리 없이 빈 글로 적고(lib/talk/history.ts) ·
 *         기기 기록으로 올리지 않고(messageToRow) · 화면에 말풍선도 'N초 동안 생각함' 줄도 그리지 않는다(Talk.tsx · lib/talk/thinking.ts thinkingPlan)
 *   2026-12-14 손님 차례(조용히 닫는 차례 · 결과 차례가 아닌)가 자리표시뿐이면 — 엔진이 '답을 쓰라'로 한 번 더 부르고, 그래도 보일 것이 없으면 흘러나간 글을 거두고
 *         '답하지 못했어요' 실패 줄(말없이 끝나지 않는다 — lib/talk/engine.ts unseen · close 끝 그물 · scripts/rule-no-silent-answer.test.ts). 자리표시 글은 그때도 보이지 않는다
 * 판별은 "차례 전체 글이 그것뿐일 때"만 — 문장 속에 그 글자가 들어간 정상 답은 건드리지 않는다.
 * 규칙 시험: scripts/rule-no-empty-reply.test.ts
 */

/** 괄호 없이도 자리표시인 말(공백 · 대소문자 무시) */
const BARE = new Set(["답장없음", "응답없음", "답변없음", "대답없음", "답없음", "말없음", "할말없음", "무응답", "출력없음", "noreply", "noresponse", "noanswer", "noreplyneeded", "noresponseneeded", "nooutput", "silence", "silent"]);
/** 괄호 · 꺾쇠로 감쌌을 때만 자리표시인 말 — 맨말 '없음' 은 정상 답일 수 있다 */
const WRAPPED = new Set(["없음", "생략", "침묵", "빈답", "빈답장", "none", "nothing", "empty", "null", "blank", "n/a", "na"]);
const OPEN = "([{<（［｛〈《【「『";
const CLOSE = ")]}>）］｝〉》】」』";
/** 감싸는 꾸밈(굵게 · 기울임 · 따옴표)과 끝 문장 부호 */
const DECOR = /^[*_~`"'“”‘’]+|[*_~`"'“”‘’.。…!！]+$/g;

/** 차례 전체 글이 '할 말 없음'뿐인가 — 빈 글 · 공백 · 빈 괄호 · 점뿐 · (답장 없음) · (no reply) 따위 */
export function isNoReply(text: string): boolean {
  let flat = text.normalize("NFKC").replace(/\s+/g, "").toLowerCase().replace(DECOR, "");
  if (!flat || /^[.…·\-—_*~]+$/.test(flat)) return true;
  let wrapped = false;
  while (flat.length >= 2 && OPEN.includes(flat[0]) && CLOSE.indexOf(flat.at(-1) ?? "") === OPEN.indexOf(flat[0])) {
    flat = flat.slice(1, -1).replace(DECOR, "");
    wrapped = true;
  }
  if (!flat || /^[.…·\-—_*~]+$/.test(flat)) return true;
  return BARE.has(flat) || (wrapped && WRAPPED.has(flat));
}

/** 할 말 없는 AI 답 — 글이 '말 없음'뿐이고 카드 · 보기도 없다(끊긴 · 실패한 답은 그 한 줄을 보여야 하니 아니다) */
export function isSilentAnswer(message: Pick<TalkMessage, "role" | "text" | "cards" | "choices" | "failed" | "cut">): boolean {
  return message.role === "assistant" && !message.failed && !message.cut && !message.cards?.length && !message.choices?.length && isNoReply(message.text ?? "");
}
