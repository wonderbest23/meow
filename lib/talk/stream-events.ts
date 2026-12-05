import { plainText } from "./bubbles";
import type { TalkEvent, TalkMessage } from "./protocol";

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
/** 말풍선 하나의 글자 상한(명세 01 ② B-7) — 넘으면 문장 끝에서 자른다 */
export const TALK_BUBBLE_MAX = 400;
/** AI 호출 다시 시도 — 운영자 스위치(기본 꺼짐). 켜도 걸음마다 한 번, 다시 해도 같은 실패는 다시 부르지 않는다 */
export const TALK_MODEL_RETRY_ENV = "TALK_MODEL_RETRY";
export const talkModelRetryEnabled = (env: Record<string, string | undefined> = process.env) => env[TALK_MODEL_RETRY_ENV]?.trim() === "1";
/** 다시 불러 볼 만한 실패 — 연결 · 혼잡 · 시간 초과. 요청 모양 · 인증 · 거절 · 취소는 다시 해도 같다 */
export const TALK_RETRYABLE = new Set(["unavailable", "rate_limited", "timeout"]);

const LIST = /^\s*(?:\d{1,2}[.)]|[-*•·])\s+/;
const PARAGRAPH_GAP = /\n[ \t]*\n+/g;
/**
 * 말풍선 안의 빈 줄 — 빈 줄처럼 보이지만(보이지 않는 글자 U+2060 한 줄) 말풍선을 나누지 않는다.
 * 실측 12-25-c 결과 말풍선은 하나 안에 빈 줄을 둔 두 문단이다(lib/talk/measured-approval-after.json result). 보통 답의 빈 줄은 예전처럼 말풍선을 나눈다
 */
export const BUBBLE_INNER_GAP = "\n\u2060\n";

/** 앱 코드 사실: 위치를 0~글 길이로 묶고, 앞 값보다 작으면 앞 값으로 고친다 */
export function normalizeParts(parts: readonly number[], length: number): number[] {
  const out: number[] = [];
  for (const raw of parts) {
    const value = Math.min(length, Math.max(0, Number.isFinite(raw) ? Math.floor(raw) : 0));
    out.push(out.length && value < out[out.length - 1] ? out[out.length - 1] : value);
  }
  return out;
}

/** 자르는 위치로 말풍선 조각을 — 앞뒤 빈칸은 다듬고 빈 조각은 버린다 */
export function splitByParts(text: string, parts: readonly number[] | undefined): string[] {
  const cuts = normalizeParts(parts ?? [], text.length);
  const out: string[] = [];
  let from = 0;
  for (const cut of [...cuts, text.length]) {
    const piece = text.slice(from, cut).replace(/^\s*\n|\s+$/g, "").trim();
    if (piece) out.push(piece);
    from = cut;
  }
  return out;
}

/** 문단(빈 줄) 범위 — 목록으로 시작하는 문단은 앞 문단에 붙는다(lib/talk/bubbles.ts aiBubbles 와 같은 경계) */
function paragraphRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let start = 0;
  const push = (from: number, to: number) => {
    if (!text.slice(from, to).trim()) return;
    if (ranges.length && LIST.test(text.slice(from, to).replace(/^\s*\n/, ""))) ranges[ranges.length - 1][1] = to;
    else ranges.push([from, to]);
  };
  for (const gap of text.matchAll(PARAGRAPH_GAP)) { push(start, gap.index!); start = gap.index! + gap[0].length; }
  push(start, text.length);
  return ranges;
}

/** 말풍선 하나가 상한을 넘으면 상한 안의 마지막 문장 끝(없으면 줄바꿈 · 빈칸)에서 자른 시작 위치들 */
function longCuts(text: string, from: number, to: number): number[] {
  const cuts: number[] = [];
  let start = from;
  while (text.slice(start, to).trim().length > TALK_BUBBLE_MAX) {
    const lead = text.slice(start).length - text.slice(start).trimStart().length;
    const window = text.slice(start + lead, start + lead + TALK_BUBBLE_MAX);
    const ends = [...window.matchAll(/[.!?。…](?=\s)|\n/g)].map((match) => match.index! + match[0].length);
    const spaces = [...window.matchAll(/\s/g)].map((match) => match.index!);
    const at = (ends.filter((index) => index > 0).at(-1) ?? spaces.filter((index) => index > 0).at(-1) ?? TALK_BUBBLE_MAX);
    start = start + lead + at;
    cuts.push(start);
  }
  return cuts;
}

/** 확정 답의 parts — 빈 줄 경계 + 400자 넘는 말풍선은 문장 끝에서 */
export function bubbleParts(text: string): number[] {
  const parts: number[] = [];
  paragraphRanges(text).forEach(([from, to], index) => {
    if (index) parts.push(from);
    parts.push(...longCuts(text, from, to));
  });
  return parts;
}

/** 화면의 말풍선 — parts 가 있으면 그 위치로, 없으면(예전 기록) 같은 규칙으로 계산. 서식 표시는 말풍선마다 지운다 */
export function talkBubbles(text: string, parts: readonly number[] | undefined, options: { keepBold?: boolean; keepCode?: boolean } = {}): string[] {
  const pieces = parts ? splitByParts(text, parts) : splitByParts(text, bubbleParts(text));
  // keepBold: **굵게** 표시를 남긴다 — 화면이 말풍선마다 첫 한 번만 굵게(lib/talk/reply-style.ts boldOnce)
  return pieces.map((piece) => plainText(piece, options).trim()).filter(Boolean);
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
