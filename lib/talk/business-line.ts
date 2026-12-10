import raw from "../../data/talk/business-line.json";

/*
 * 사업과 상관없는 말에 답한 뒤 붙이는 '사업으로 잇는 한 줄' — 문장은 표(data/talk/business-line.json) 한 곳에서 코드가 만든다.
 * 2026-12-10 손님 대화 점검 12차 22: "주말에 볼 만한 영화 추천해 주세요" 답 끝에 AI 가 지은 "카페 운영에 도움이 필요하시면 가게 홍보용 메뉴판 이미지나 PDF를 바로 만들어 드릴 수 있어요."
 *   — 지침이 '저장된 사업에 지금 해 줄 일 하나를 말하라'고 해 묻지 않은 만들 것 목록이 나왔다.
 *   ① 문장: 저장된 사업 이름(짧을 때만) + 정해진 한 문장 — 상태 덩어리(/api/talk)에 머리 BUSINESS_LINE_HEAD 와 함께 싣는다
 *   ② 지침(lib/talk/prompt.ts GENERAL_STEER): 그 문장을 글자 그대로 제 문단으로 — 지침에는 한국어 문장이 없다
 *   ③ 확정 답(lib/talk/engine.ts): 그 문장이 답에 있으면 맨 끝 문단에 그 한 문장만(같은 문단 · 뒤의 다른 권유 문장은 뺀다). 손님 말이 벗어났는지는 코드가 가르지 않는다(AI 가 판단)
 * 규칙 시험: scripts/rule-off-topic-tail.test.ts
 */
const TABLE = raw as { head: string; withBusiness: string; noName: string; noBusiness: string; businessMax: number };
export const BUSINESS_LINE_HEAD = TABLE.head;

/** 그 한 문장 — 저장된 사업이 있으면 그 이름(길면 '사업'), 없으면 사업 준비 */
export function businessLine(business: { title: string } | null): string {
  if (!business) return TABLE.noBusiness;
  const title = business.title.replace(/\s+/g, " ").trim();
  const name = title && title.length <= TABLE.businessMax && !/[A-Za-z]/.test(title) ? title : TABLE.noName;
  return TABLE.withBusiness.replace("{business}", name);
}
/** 상태 덩어리에 싣는 줄 */
export const businessLineState = (business: { title: string } | null) => `${TABLE.head} ${businessLine(business)}`;
/** 상태 덩어리에서 그 문장을 다시 읽는다(없으면 빈 글) */
export function businessLineIn(state: string): string {
  const at = state.indexOf(TABLE.head);
  return at < 0 ? "" : state.slice(at + TABLE.head.length).split("\n")[0]!.trim();
}

const squash = (text: string) => text.replace(/\s+/g, "");
const splitSentences = (text: string) => text.trim().split(/(?<=[.!?。])\s+/).filter(Boolean);
/** 권유 문장 — 그 줄과 같은 문단에 덧붙은 '…하시면 … 드릴 수 있어요 / 드릴게요 / 말씀해 주세요' */
const OFFER = /(?:시면|면)\s[^.!?]*(?:드릴\s?수\s?있어요|드릴게요|드려요|말씀해\s?주세요)[.!]?$/;

/**
 * 확정 답의 끝 — 그 문장(line)이 답에 있으면 다른 곳의 그 문장은 빼고 맨 끝 문단에 그 한 문장만 둔다. 그 문장이 든 문단의 다른 권유 문장도 뺀다.
 * 그 문장이 없으면 그대로(사업 이야기 답 · 인사 — 손님 말을 코드가 가르지 않는다)
 */
export function businessLineTail(text: string, line: string): string {
  if (!line || !squash(text).includes(squash(line))) return text;
  const paragraphs = text.split(/\n[ \t]*\n/).map((paragraph) => {
    const lines = paragraph.split("\n").map((row) => {
      if (!squash(row).includes(squash(line))) return row;
      const lead = row.match(/^\s*/)?.[0] ?? "";
      // 그 문장을 뺀다 — 그 문장이 든 줄의 다른 권유 문장도(같은 뜻 두 줄 · 만들 것 목록)
      const kept = splitSentences(row.split(line).join(" ")).filter((sentence) => !OFFER.test(sentence)).join(" ");
      return kept ? `${lead}${kept}` : null;
    }).filter((row): row is string => row !== null);
    return lines.join("\n");
  }).filter((paragraph) => paragraph.trim());
  return [...paragraphs, line].join("\n\n");
}
