import table from "../../data/talk/card-text.json";

/*
 * 대화 카드 글 규칙(2026-12-11 사장님 '쓸데없는 문구는 없어졌으면' · '가독성이 떨어지잖아') — 글은 data/talk/card-text.json 한 곳.
 *   카드에는 제목 · 칸 · 단추 · 새 사실만. 제목 · 칸 · 단추를 되풀이하는 도움 문장은 없고, 상태 · 종류는 제목 옆 작은 표.
 * 규칙 시험: scripts/rule-card-text-plain.test.ts · 화면 규칙 scripts/ui-rules.d/card-text-plain.mjs
 */
type Helper = { pattern: string; why: string; examples: string[] };
export const CARD_HELPERS: readonly { re: RegExp; why: string; examples: readonly string[] }[] = (table.helper as Helper[]).map((row) => ({ re: new RegExp(row.pattern, "i"), why: row.why, examples: row.examples }));

/*
 * 코드가 쓰는 카드 앞 · 뒤 한 줄(data/talk/card-text.json lead) — 많아야 짧은 한 문장 · 카드 제목 · 단추 · 누르는 법을 되풀이하지 않는다 · 안전 약속이 있으면 그 한 문장.
 * 빈 글이면 줄 없이 카드만. 2026-12-11 사장님 '가독성이 떨어지잖아'(신청 카드 앞 두 문장). 규칙 시험: scripts/rule-card-text-plain.test.ts 10
 */
export type CardLeadKey = keyof typeof table.lead;
export const CARD_LEAD = Object.fromEntries(Object.entries(table.lead).map(([key, row]) => [key, row.text])) as Readonly<Record<CardLeadKey, string>>;
/** 카드 종류 ↔ /dev/talk-cards 장면 표(data/talk/card-text.json kinds) */
export const CARD_KIND_SCENES: Readonly<Record<string, readonly string[]>> = table.kinds;

/** 카드 글 한 줄이 되풀이 도움 문장 꼴이면 그 까닭(무엇이 이미 말하는가), 아니면 빈 글. 줄바꿈 묶음 글자(U+2060 · U+00A0)는 빼고 본다 */
export function cardHelperLine(text: string): string {
  const plain = text.replace(/⁠/g, "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
  if (!plain) return "";
  return CARD_HELPERS.find((helper) => helper.re.test(plain))?.why ?? "";
}
