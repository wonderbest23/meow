/*
 * AI 답 하나를 말풍선 여러 개로 — 빈 줄(문단)이 경계다. 목록(번호 · 점)으로 시작하는 문단은 앞 문단과 같은 말풍선에 남는다(목록 첫 줄에서 갈라지지 않게).
 * 근거: 참고 앱은 한 답을 여러 말풍선으로 자른다(명세 01 §2-2 '한 메시지 = 여러 말풍선' · 02 §2-1 parts). 우리는 글 안의 빈 줄을 경계로 읽는다(저장 모양은 그대로).
 * 규칙 시험: scripts/talk-flow.test.ts (f)
 */
const LIST = /^\s*(?:\d{1,2}[.)]|[-*•·])\s+/;

export function aiBubbles(text: string): string[] {
  const out: string[] = [];
  for (const paragraph of text.split(/\n[ \t]*\n+/).map((item) => item.replace(/^\s*\n|\s+$/g, "")).filter((item) => item.trim())) {
    if (out.length && LIST.test(paragraph)) out[out.length - 1] = `${out[out.length - 1]}\n\n${paragraph}`;
    else out.push(paragraph.trim());
  }
  return out;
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
/** keepCode: 한 줄 안의 `코드` 표시를 남긴다 — 화면이 회색 코드 칸으로 그린다(lib/talk/reply-style.ts codePieces · 실측 12-25-c) */
export function plainText(text: string, options: { keepBold?: boolean; keepCode?: boolean } = {}): string {
  return text
    .replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]{1,500})\)/g, "$1 $2")
    .replace(/\*\*([^*\n]+?)\*\*/g, options.keepBold ? "\u0000$1\u0001" : "$1").replace(/__([^_\n]+?)__/g, "$1")
    .replace(/(^|[^*\w])\*([^*\n]+?)\*(?=[^*\w]|$)/g, "$1$2")
    .replace(/`{1,3}([^`]*?)`{1,3}/g, (whole, inner: string) => (options.keepCode && /^`[^`\n]+`$/.test(whole) ? whole : inner))
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "")
    .replace(/^[ \t]*>[ \t]?/gm, "")
    .replace(/^[ \t]*\|?(?:[ \t]*:?-{3,}:?[ \t]*\|)+[ \t]*:?-{0,}:?[ \t]*$/gm, "")
    .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, "")
    .replace(/^[ \t]*\*[ \t]+/gm, "- ")
    .replace(/\u0000/g, "**").replace(/\u0001/g, "**");
}
