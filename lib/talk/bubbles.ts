import BUBBLE from "./bubble-measured.json";
import { isListLine, LIST_INDENT_SOURCE, LIST_MARK_SOURCE, startsList } from "./sentences";
/** 줄 첫머리 목록 항목인 줄(목록 꼴은 한 곳 — lib/talk/sentences.ts) — 들여쓰기는 빈칸 · 탭 · 전각 빈칸 */
const ITEM_LINE = new RegExp(`^(${LIST_INDENT_SOURCE}*)${LIST_MARK_SOURCE}[ \\t]+\\S`);
const indentWidth = (lead: string) => lead.replace(/\t/g, "    ").length;
/**
 * 줄 첫머리 목록 항목의 시작 자리 — top: 그 목록의 가장 얕은 줄(윗 항목)만, sub: 들여쓴 하위 항목만.
 *   앞에 나온 항목보다 깊이 들여쓴 항목은 하위 항목이다(그 앞 줄들만 보고 정한다 — 흐르는 중에 더 온 글로 바뀌지 않게).
 *   2026-12-20 PR #961 대조 3차: 하위 항목까지 '항목 시작'으로 세어 윗 항목과 하위 항목이 다른 말풍선으로 갈렸다
 */
function itemStarts(text: string, from: number, to: number): { top: number[]; sub: number[] } {
  const top: number[] = [], sub: number[] = [];
  let base: number | undefined, at = from;
  for (const line of text.slice(from, to).split("\n")) {
    const found = ITEM_LINE.exec(line);
    if (found) {
      const width = indentWidth(found[1]);
      if (base === undefined || width <= base) { base = width; top.push(at); } else sub.push(at);
    }
    at += line.length + 1;
  }
  return { top, sub };
}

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
 *   항목 = 그 목록의 가장 얕은 줄의 번호 · 점(LIST)부터 다음 윗 항목 시작 앞까지(이름 줄 아래 설명 줄 · 들여쓴 하위 항목도 그 항목). 항목 하나가 넘으면 하위 항목 앞이 먼저.
 *   규칙 시험: scripts/talk-bubble-delivery.test.ts 5) · 7)
 * 흐르는 동안(settledCuts) — 자른 자리마다 더 올 글과 상관없이 정해졌는지도 함께 낸다:
 *   (가)는 목록이 상한 안인지에 달려 문단이 끝나야 정해진다(needsEnd — 목록이 자라 상한을 넘으면 (나)로 바뀐다). (나) · (다)는 창(상한만큼의 글)이 다 왔고
 *   창 안에서 시작한 마지막 줄이 항목인지 정해졌으면 정해진다(reach · 2026-12-20 PR #961 대조 2차 — 흐르는 중 첫 말풍선이 앞 글만으로 떴다가 항목이 붙어 커졌다 · 같은 시험 6)
 */
type Cut = { at: number; needsEnd: boolean; reach: number };
function longCuts(text: string, from: number, to: number): Cut[] {
  const cuts: Cut[] = [];
  const { top: items, sub: subItems } = itemStarts(text, from, to);
  let start = from;
  while (text.slice(start, to).trim().length > TALK_BUBBLE_MAX) {
    const lead = text.slice(start).length - text.slice(start).trimStart().length;
    const head = start + lead, inWindow = (index: number) => index > head && index <= head + TALK_BUBBLE_MAX;
    const listStart = items[0];
    let cut: number | undefined, needsEnd = false;
    if (listStart !== undefined && inWindow(listStart) && text.slice(listStart, to).trim().length <= TALK_BUBBLE_MAX) { cut = listStart; needsEnd = true; }
    else cut = items.filter(inWindow).at(-1);
    // 윗 항목 하나(하위 항목까지)가 상한을 넘을 때만 그 안에서 — 하위 항목 앞이 먼저, 없으면 문장 끝
    if (cut === undefined) cut = subItems.filter(inWindow).at(-1);
    if (cut === undefined) {
      const window = text.slice(head, head + TALK_BUBBLE_MAX);
      // 목록 번호의 점("3.")은 문장 끝이 아니다 — 번호만 앞 말풍선에 남고 내용이 다음 말풍선으로 넘어가지 않게
      const ends = [...window.matchAll(/(?<!(?:^|\n)[ \t]*\d{1,2})[.!?。…](?=\s)|\n/g)].map((match) => match.index! + match[0].length);
      const spaces = [...window.matchAll(/\s/g)].map((match) => match.index!);
      cut = head + (ends.filter((index) => index > 0).at(-1) ?? spaces.filter((index) => index > 0).at(-1) ?? TALK_BUBBLE_MAX);
    }
    start = cut;
    cuts.push({ at: start, needsEnd, reach: head + TALK_BUBBLE_MAX });
  }
  return cuts;
}

/** 확정 답의 parts — 빈 줄 경계 + 상한 넘는 말풍선은 문장 끝에서 */
export function bubbleParts(text: string): number[] {
  return cutsOf(text).map((cut) => cut.at);
}
function cutsOf(text: string): Array<Cut & { range: number; boundary: boolean }> {
  const out: Array<Cut & { range: number; boundary: boolean }> = [];
  paragraphRanges(text).forEach(([from, to], index) => {
    if (index) out.push({ at: from, needsEnd: false, reach: from, range: index, boundary: true });
    for (const cut of longCuts(text, from, to)) out.push({ ...cut, range: index, boundary: false });
  });
  return out;
}

/** 목록 표시('12. ' · '- ')인지 정해지는 글자 수 — 빈칸을 뺀 문단 첫 네 글자면 목록인지 아닌지 더는 바뀌지 않는다 */
const LIST_DECIDED = 4;
/**
 * 흐르는 중인 글의 자른 자리 가운데 더 올 글과 상관없이 정해진 것(앞에서부터 이어진 것만) — 흐르는 동안 보일 말풍선(lib/talk/stream-events.ts settledBubbles)이 쓴다.
 *   빈 줄 경계: 그 문단이 목록(앞 말풍선에 붙는다)이 아닌 것이 정해져야(뒤 문단이 있거나 첫 네 글자가 왔다).
 *   상한 자리: 그 문단이 끝났으면(뒤 문단이 정해졌으면) 정해진다. 아니면 (가) 목록 앞 자리는 아직(목록이 자랄 수 있다), 그 밖은 창이 다 오고 창 안에서 시작한 끝 줄이 항목인지 정해졌을 때
 */
export function settledCuts(text: string): number[] {
  const ranges = paragraphRanges(text), cuts = cutsOf(text);
  const lastLineAt = text.lastIndexOf("\n") + 1, lastLine = text.slice(lastLineAt);
  // 글 끝 줄이 항목인지 아직 모른다 — 목록 표시('12.')는 세 글자까지라 빈칸 뺀 네 글자가 오면 정해진다(문단 첫머리와 같은 셈)
  const lineOpen = !isListLine(lastLine) && lastLine.trim().length < LIST_DECIDED;
  // 문단 index 가 정해졌는가 — 뒤 문단이 있고 그 문단의 시작이 목록인지 정해졌다
  const startDecided = (index: number) => index < ranges.length - 1 || text.slice(ranges[index]![0]).trimStart().length >= LIST_DECIDED;
  const closed = (index: number) => index < ranges.length - 1 && startDecided(index + 1);
  const out: number[] = [];
  for (const cut of cuts) {
    const ok = cut.boundary ? startDecided(cut.range) : closed(cut.range) || (!cut.needsEnd && text.length > cut.reach && !(lineOpen && lastLineAt <= cut.reach));
    if (!ok) break;
    out.push(cut.at);
  }
  return out;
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
