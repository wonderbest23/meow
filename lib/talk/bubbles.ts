import BUBBLE from "./bubble-measured.json";
import { LIST_MARK_SOURCE, startsList } from "./sentences";
/** 줄 첫머리 목록 항목의 시작 자리(목록 꼴은 한 곳 — lib/talk/sentences.ts) */
const ITEM_START = new RegExp(`(?:^|\\n)(?=[ \\t]*${LIST_MARK_SOURCE}[ \\t]+\\S)`, "g");

/*
 * AI 답 하나를 말풍선 여러 개로 — 빈 줄(문단)이 경계다. 목록(번호 · 점)으로 시작하는 문단은 앞 문단과 같은 말풍선에 남는다(목록 첫 줄에서 갈라지지 않게).
 * 한 말풍선이 상한(실측 표 talk/bubble.maxChars — 사본 lib/talk/bubble-measured.json)을 넘으면 상한 안의 마지막 문장 끝에서 자른다 — 목록은 한 말풍선에 둔다(longCuts).
 * 근거: 참고 앱은 한 답을 여러 말풍선으로 자른다(명세 01 §2-2 '한 메시지 = 여러 말풍선' · 02 §2-1 parts · 21 S1 400자). 우리는 글 안의 빈 줄을 경계로 읽는다(저장 모양은 그대로).
 * 화면(lib/talk/stream-events.ts talkBubbles) · 서버의 확정 답 parts · 알림의 말풍선 수(lib/push/room-fields.ts)가 이 한 곳의 자르기를 쓴다.
 * 규칙 시험: scripts/talk-flow.test.ts (f) · scripts/talk-bubble-delivery.test.ts 3)
 */
/** 말풍선 하나의 글자 상한(명세 01 ② B-7 · 21 S1) — 넘으면 문장 끝에서 자른다 */
export const TALK_BUBBLE_MAX: number = BUBBLE.maxChars;
const PARAGRAPH_GAP = /\n[ \t]*\n+/g;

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

/** 문단(빈 줄) 범위 — 목록으로 시작하는 문단은 앞 문단에 붙는다 */
export function paragraphRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let start = 0;
  const push = (from: number, to: number) => {
    if (!text.slice(from, to).trim()) return;
    if (ranges.length && startsList(text.slice(from, to).replace(/^\s*\n/, ""))) ranges[ranges.length - 1][1] = to;
    else ranges.push([from, to]);
  };
  for (const gap of text.matchAll(PARAGRAPH_GAP)) { push(start, gap.index!); start = gap.index! + gap[0].length; }
  push(start, text.length);
  return ranges;
}

/*
 * 말풍선 하나가 상한을 넘으면 자를 자리 — 목록은 한 말풍선에 둔다(2026-12-20 손님 대화 점검: 앞 글 + 번호 목록이 합쳐 넘자 목록 가운데가 갈리고, 긴 항목은 번호 없는 조각 말풍선이 됐다).
 *   차례: (가) 목록 전체가 상한 안이면 목록 시작 앞 → (나) 목록이 상한을 넘으면 창 안의 마지막 항목 시작 앞 → (다) 목록 밖 글이거나 항목 하나가 상한을 넘을 때만 문장 끝(없으면 줄바꿈 · 빈칸).
 *   항목 = 줄 첫머리의 번호 · 점(LIST)부터 다음 항목 시작 앞까지(이름 줄 아래 설명 줄도 그 항목). 규칙 시험: scripts/talk-bubble-delivery.test.ts 5)
 */
function longCuts(text: string, from: number, to: number): number[] {
  const cuts: number[] = [];
  const items = [...text.slice(from, to).matchAll(ITEM_START)].map((match) => from + match.index! + match[0].length);
  let start = from;
  while (text.slice(start, to).trim().length > TALK_BUBBLE_MAX) {
    const lead = text.slice(start).length - text.slice(start).trimStart().length;
    const head = start + lead, inWindow = (index: number) => index > head && index <= head + TALK_BUBBLE_MAX;
    const listStart = items[0];
    let cut: number | undefined;
    if (listStart !== undefined && inWindow(listStart) && text.slice(listStart, to).trim().length <= TALK_BUBBLE_MAX) cut = listStart;
    else cut = items.filter(inWindow).at(-1);
    if (cut === undefined) {
      const window = text.slice(head, head + TALK_BUBBLE_MAX);
      // 목록 번호의 점("3.")은 문장 끝이 아니다 — 번호만 앞 말풍선에 남고 내용이 다음 말풍선으로 넘어가지 않게
      const ends = [...window.matchAll(/(?<!(?:^|\n)[ \t]*\d{1,2})[.!?。…](?=\s)|\n/g)].map((match) => match.index! + match[0].length);
      const spaces = [...window.matchAll(/\s/g)].map((match) => match.index!);
      cut = head + (ends.filter((index) => index > 0).at(-1) ?? spaces.filter((index) => index > 0).at(-1) ?? TALK_BUBBLE_MAX);
    }
    start = cut;
    cuts.push(start);
  }
  return cuts;
}

/** 확정 답의 parts — 빈 줄 경계 + 상한 넘는 말풍선은 문장 끝에서 */
export function bubbleParts(text: string): number[] {
  const parts: number[] = [];
  paragraphRanges(text).forEach(([from, to], index) => {
    if (index) parts.push(from);
    parts.push(...longCuts(text, from, to));
  });
  return parts;
}

/** 말풍선 글(서식 표시는 그대로) — 화면 · 알림 수가 같은 자르기 */
export function aiBubbles(text: string): string[] {
  return splitByParts(text, bubbleParts(text));
}

/**
 * 흘러나오는 중인 글 — 끝에 닫히지 않은 `<…` · `[…` 가 있으면 닫힐 때까지 보이지 않는다(반쪽 꼬리표 · 링크 글자를 손님에게 보이지 않게).
 * 근거: 명세 02 §2-3 조각 그리기 규칙 [확인]. 다 쓴 글에는 쓰지 않는다.
 */
export function holdPartial(text: string): string {
  let cut = text.length;
  const open = text.lastIndexOf("<");
  if (open >= 0 && text.indexOf(">", open) < 0) cut = Math.min(cut, open);
  const bracket = text.lastIndexOf("[");
  if (bracket >= 0 && text.indexOf("]", bracket) < 0) cut = Math.min(cut, bracket);
  return text.slice(0, cut);
}

/**
 * 날짜 · 시각 줄 — 대화 무리의 맨 위에 한 번. 첫 말이거나, 앞 말과 30분 넘게 비었거나, 날짜가 바뀌면 붙는다.
 * 모양: 오늘이면 "오늘 오후 2:41", 어제면 "어제 오전 9:05", 그 밖은 "2026. 12. 3". 근거: 명세 01 §2-4 [확인](오늘 · 어제 + a h:mm, 그 밖 yyyy. M. d).
 */
export const TALK_GAP_MS = 30 * 60 * 1000;
export function whenLine(at: number, before: number | null, now: number): string | null {
  const day = (time: number) => new Date(time).toDateString();
  if (before !== null && at - before <= TALK_GAP_MS && day(at) === day(before)) return null;
  const date = new Date(at), hour = date.getHours(), clock = `${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}:${String(date.getMinutes()).padStart(2, "0")}`;
  if (day(at) === day(now)) return `오늘 ${clock}`;
  if (day(at) === day(now - 24 * 60 * 60 * 1000)) return `어제 ${clock}`;
  return `${date.getFullYear()}. ${date.getMonth() + 1}. ${date.getDate()}`;
}

/**
 * AI 글의 서식 표시를 지운다 — 대화는 말이라 **굵게** · # 제목 · `코드` · [글](주소) · 표 줄이 글자 그대로 보이면 안 된다(지침에서도 금지 — lib/talk/prompt.ts).
 * 목록 표시(1. · -)와 줄바꿈은 남긴다. [글](주소)는 "글 주소" 로. 흘러나오는 중에도 같은 함수(닫히지 않은 ** 는 그대로 두었다가 닫히면 지운다).
 */
/** keepBold: 말풍선용 — **굵게** 표시는 남긴다(화면이 말풍선마다 첫 한 번만 굵게, lib/talk/reply-style.ts boldOnce) */
export function plainText(text: string, options: { keepBold?: boolean } = {}): string {
  return text
    .replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]{1,500})\)/g, "$1 $2")
    .replace(/\*\*([^*\n]+?)\*\*/g, options.keepBold ? "\u0000$1\u0001" : "$1").replace(/__([^_\n]+?)__/g, "$1")
    .replace(/(^|[^*\w])\*([^*\n]+?)\*(?=[^*\w]|$)/g, "$1$2")
    .replace(/`{1,3}([^`]*?)`{1,3}/g, "$1")
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "")
    .replace(/^[ \t]*>[ \t]?/gm, "")
    .replace(/^[ \t]*\|?(?:[ \t]*:?-{3,}:?[ \t]*\|)+[ \t]*:?-{0,}:?[ \t]*$/gm, "")
    .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, "")
    .replace(/^[ \t]*\*[ \t]+/gm, "- ")
    .replace(/\u0000/g, "**").replace(/\u0001/g, "**");
}
