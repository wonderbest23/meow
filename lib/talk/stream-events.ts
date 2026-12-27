import { bubbleParts, holdPartial, normalizeParts, plainText, settledCuts, splitByParts } from "./bubbles";
import type { TalkEvent, TalkMessage } from "./protocol";
import { breakTagsToLines, customerText } from "./customer-words";
import { repeatedBlocks } from "./repeat-blocks";

/*
 * 대화 흐름의 사건 — 참고 앱 앱 코드 사실(명세 02 §2-3 `B/r93.java:1263-1495` · 01 §2-3 `JADX/b12.java:100-113` · 00 §5)과 우리 규칙(01 ② A-3 · A-4 · B-7)을 한 곳에.
 *   activity  { state, label, typing?, toolUsed? } — thinking + typing:true 는 AI 글 첫 조각 바로 앞(걸음마다 한 번). toolUsed 는 이번 차례에 도구를 한 번이라도 썼으면 켜진 채(`JADX/rr1.java:31`)
 *   text      { text, seg? } — seg = 걸음 번호. 같은 seg 는 이어 붙이고, seg 가 바뀌면 새 덩어리(delta{seg,text})
 *   retract   { seg } — 그 덩어리부터 거둔다(assistant_partial{retracted:true}). 엔진은 AI 호출을 다시 시도하기 직전에만 낸다
 *   assistant { text, parts } — 확정 답(끝에 한 번). parts = 말풍선을 자르는 글자 위치(`B/g7f.java:1232-1257`)
 *   system    { event: "chat_response_interrupted" } — 글이 나오다 끊겼다(`J/e12.java:14,112`)
 * 화면(app/plan/talk/Talk.tsx) · 서버 기록(lib/talk/history.ts)은 talkStreamText 하나로 같은 글을 모은다. 규칙 시험: scripts/talk-stream.test.ts
 */
export type TalkRetractEvent = { type: "retract"; seg: number };
export type TalkAssistantEvent = { type: "assistant"; text: string; parts: number[] };
export type TalkSystemEvent = { type: "system"; event: "chat_response_interrupted" };
export type TalkStreamEvent = TalkRetractEvent | TalkAssistantEvent | TalkSystemEvent;

/** 다시 시도할 때 활동 한 줄(명세 01 ② A-4) */
export const TALK_RETRYING = "다시 시도하는 중";
/** thinking + typing:true 의 활동 줄(명세 01 §2-3 `JADX/b12.java:100-113` 앱 안 상태 Typing — 앱 고정 문구 "Typing…"). 구현(대입): 우리 thinking 문구("생각하는 중", lib/talk/tools.ts) 모양에 맞춘 우리말 */
export const TALK_TYPING = "입력하는 중";
/** 말풍선 자르기는 lib/talk/bubbles.ts 한 곳(상한은 실측 표 talk/bubble.maxChars) — 예전 자리에서 부르던 이름 그대로 */
export { bubbleParts, normalizeParts, splitByParts, TALK_BUBBLE_MAX } from "./bubbles";
/** AI 호출 다시 시도 — 운영자 스위치(기본 꺼짐). 켜도 걸음마다 한 번, 다시 해도 같은 실패는 다시 부르지 않는다 */
export const TALK_MODEL_RETRY_ENV = "TALK_MODEL_RETRY";
export const talkModelRetryEnabled = (env: Record<string, string | undefined> = process.env) => env[TALK_MODEL_RETRY_ENV]?.trim() === "1";
/** 다시 불러 볼 만한 실패 — 연결 · 혼잡 · 시간 초과. 요청 모양 · 인증 · 거절 · 취소는 다시 해도 같다 */
export const TALK_RETRYABLE = new Set(["unavailable", "rate_limited", "timeout"]);

/** 이 자리가 빈 줄(문단 사이)인가 — 자리 둘레의 빈칸만 본다 */
const NEAR = 40, betweenParagraphs = (text: string, at: number) => `${text.slice(Math.max(0, at - NEAR), at).match(/\s*$/)![0]}${text.slice(at, at + NEAR).match(/^\s*/)![0]}`.split("\n").length > 2;
/** 화면의 말풍선 — parts 가 있으면 그 위치로, 없으면(예전 기록) 같은 규칙으로 계산. 서식 표시는 말풍선마다 지운다 */
export function talkBubbles(text: string, parts: readonly number[] | undefined, options: { keepBold?: boolean; /** 아직 흐르는 글 — 확정 답은 엔진이 이미 되풀이를 걸렀다 */ live?: boolean } = {}): string[] {
  // 줄바꿈 태그(<br>)는 말풍선을 자르기 전에 줄바꿈으로 — 자른 뒤에 바꾸면 태그만 든 문단이 글자 없는 말풍선이 된다(2026-12-23 독립 대조 · scripts/rule-text-letters-kept.test.ts 1-4).
  // 자리(parts)가 온 글은 그 자리 그대로 자른다(확정 답은 엔진이 이미 바꿨다 · 태그가 든 채 저장된 옛 기록의 자리는 옛 글 기준) — 그래서 글자 없는 조각은 어느 길에서든 버린다
  const source = parts ? text : breakTagsToLines(text);
  const cuts = [0, ...normalizeParts(parts ?? bubbleParts(source), source.length), source.length];
  const pieces = cuts.slice(1).map((cut, index) => splitByParts(source.slice(cuts[index], cut), undefined)[0] ?? "");
  // keepBold: **굵게** 표시를 남긴다 — 화면이 말풍선마다 첫 한 번만 굵게(lib/talk/reply-style.ts boldOnce)
  // 흐르는 동안 보이는 말풍선도 같은 거르기 — 내부 이름이 든 문장은 확정 답 전에도 비치지 않는다(lib/talk/customer-words.ts · 확정 답은 엔진이 이미 거른다)
  // 같은 말풍선은 한 번만 — 예전 기록에 두 번 든 답 · 흐르는 동안 다시 쓰는 답(lib/talk/repeat-blocks.ts · 2026-12-11 점검 18차 2)
  //   끝난 답에서는 통째로 다시 쓴 답만 — 보낼 글 셋의 같은 맺음말은 엔진이 남긴 것이다
  const drafts = !options.live;
  const bubbles = pieces.map((piece) => customerText(plainText(piece, options).trim(), { drafts })).map((bubble, index) => ({ text: bubble, glued: index > 0 && !betweenParagraphs(source, cuts[index]!) })).filter((bubble) => bubble.text.trim());
  // 상한 때문에 문단 가운데서 나눈 말풍선은 앞 말풍선과 한 덩어리로 견준다 — 한 문단의 뒷부분이 앞부분을 '다시 쓴 글'일 수는 없다(scripts/talk-bubble-delivery.test.ts 1)
  const groups: string[][] = [];
  for (const { text: bubble, glued } of bubbles) { if (glued && groups.length) groups.at(-1)!.push(bubble); else groups.push([bubble]); }
  const drop = repeatedBlocks(groups.map((group) => group.join("\n")), { drafts });
  return groups.filter((_group, index) => !drop[index]).flat();
}

/**
 * 흘러나오는 동안 보일 말풍선 — 다 쓴(더는 바뀌지 않는) 것만. 참고 앱 실측: 최종 답은 글자가 흘러나오지 않고 말풍선 단위로 한꺼번에 뜬다
 * (1초 캡처에서 반쯤 쓴 말풍선 0번 — 저장소 밖 행동 표 03 가). 화면(Talk.tsx) · 새 답 알약(lib/talk/new-answer.ts)이 같은 함수를 쓴다.
 *   닫히지 않은 꼬리표 · 링크 앞까지만 본다(holdPartial). 자르는 위치마다 더 올 글과 상관없이 정해졌을 때만 앞 말풍선이 다 쓴 것이다(lib/talk/bubbles.ts settledCuts) —
 *   빈 줄 경계는 다음 문단이 목록(앞 말풍선에 붙는다)이 아닌 것이 정해져야, 상한 자리는 문단이 끝났거나 그 자리가 뒤 글에 달려 있지 않아야(목록 앞 자리는 목록이 자랄 수 있다).
 *   그래서 한번 보인 말풍선은 최종 답의 같은 자리 말풍선과 글자까지 같다(scripts/talk-bubble-delivery.test.ts 1 · 6).
 *   마지막 말풍선은 확정 답(assistant · parts)이 와야 보인다 — 흐름만으로는 다 썼는지 모른다.
 */
export function settledBubbles(text: string, options: { keepBold?: boolean } = {}): string[] {
  const held = holdPartial(text);
  // 줄바꿈 태그는 자리를 정하기 전에 줄바꿈으로 — 엔진의 확정 답과 같은 차례(자리가 같아야 보인 말풍선이 확정 답과 같다)
  const lined = breakTagsToLines(held), parts = settledCuts(lined);
  return parts.length ? talkBubbles(lined.slice(0, parts.at(-1)), parts.slice(0, -1), { ...options, live: true }) : [];
}
/** 흐르는 답 가운데 아직 보이는 말풍선 · 카드가 없는 것 — 그동안 '생각하는 중' 덩어리가 '답 쓰는 중'으로 돈다(lib/talk/thinking.ts thinkingPlan) */
export function talkWriting(messages: readonly TalkMessage[], streaming: string | null): string | null {
  const message = streaming ? messages.find((item) => item.id === streaming) : undefined;
  if (!message || message.parts || message.cards?.length) return null;
  return settledBubbles(message.text).length ? null : message.id;
}

/**
 * 흘러나오는 글 모으기 — 화면과 서버 기록이 같은 규칙으로 읽는다. 덩어리(seg)마다 시작 위치를 기억했다가 retract 면 거기까지 자른다.
 * assistant(확정 답)가 오면 그 글로 바꾼다.
 */
export function talkStreamText() {
  const starts = new Map<number, number>();
  return {
    apply(text: string, event: TalkEvent): string {
      if (event.type === "text") {
        if (typeof event.seg === "number" && !starts.has(event.seg)) starts.set(event.seg, text.length);
        return text + event.text;
      }
      if (event.type === "retract") {
        const at = starts.get(event.seg);
        if (at === undefined) return text;
        for (const seg of [...starts.keys()]) if (seg >= event.seg) starts.delete(seg);
        return text.slice(0, at);
      }
      if (event.type === "assistant") return event.text;
      return text;
    },
  };
}
/** 화면의 말 하나에 사건 하나 — 글 · 확정 parts · 끊김(cut: [이어서 해 줘]) */
talkStreamText.message = (message: TalkMessage, event: TalkEvent, reader: ReturnType<typeof talkStreamText>): TalkMessage => {
  if (event.type === "text" || event.type === "retract") return { ...message, text: reader.apply(message.text, event) };
  if (event.type === "assistant") return { ...message, text: reader.apply(message.text, event), parts: event.parts };
  if (event.type === "system" && event.event === "chat_response_interrupted") return message.text.trim() ? { ...message, cut: true } : message;
  return message;
};
