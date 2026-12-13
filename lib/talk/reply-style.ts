/*
 * 답변 방식 — 지침 표 · 엔진 보충 · 화면 굵게 한 번을 한 곳에(명세 01 §3-3 · ② C-13~15 · 18 · 20).
 *   근거  01 §3-3 [확인] LOG 0012 일하는 중 결과 = 말풍선 둘 · LOG 0001 찾아보기 = 결론 → 대안 → 이유 · LOG 0005/0017 "항목: 내용" 줄 · 마지막은 보기 둘 질문
 *         10 §12-5-a [본 것] 답 안 굵은 글 · 인용 블록 — 구현(실측). 굵게 횟수(말풍선에 한 번)는 ② C-20 규칙
 *   지침  lib/talk/prompt.ts TALK_RULES 가 REPLY_FORMAT · replyStyleText() 를 붙인다
 *   엔진  도구(lib/talk/tools.ts)가 손님이 이번 말에 말하지 않은 예전 값을 쓰면 turn.reused 에 이름을 넣고, 엔진(lib/talk/engine.ts)이 차례 끝에
 *         AI 가 그 말을 빠뜨렸으면 "(전에 말씀하신 ○○은 그대로 쓸게요)" 한 줄을 붙인다(② C-13)
 *   화면  app/plan/talk/Talk.tsx 가 말풍선마다 boldOnce — 첫 굵게만 <strong>, 나머지 표시는 지운다
 * 규칙 시험: scripts/talk-reply-style.test.ts
 */
export const REPLY_FORMAT = "This is a chat, not a document. Formatting is limited to three things: **bold** at most once per message bubble (one short key phrase), numbered or dash lists, and \"항목: 내용\" lines (a plain label, a colon, the content). Nothing else: no # headings, no `code`, no tables, no [text](link) links, no horizontal rules. When you list steps, use a short numbered list (1. 2. 3.).";

export const REPLY_STYLE_RULES: ReadonlyArray<{ id: string; text: string }> = [
  { id: "work-result", text: "When you report on work in progress, use two bubbles (separate them with a blank line). Bubble one: what you did and the one thing the founder must do now, if any. Bubble two, only when useful: what the founder can tell you meanwhile (\"그동안 …\"), naming any earlier values you are reusing in brackets, and a numbered list of at most three items." },
  { id: "search", text: "When you answer after looking something up, put the conclusion first, then what can be done instead, then the reason - each in its own short bubble. Every number gets its source in the same sentence (where you saw it). Points to watch go on \"항목: 내용\" lines." },
  { id: "last-action", text: "If the founder has something to do, make it the last sentence of that bubble, and only one thing (for example \"○○에서 인증을 마치면 알려 주세요\")." },
  { id: "questions", text: "If you must ask two or more things, write a numbered list, each item shaped \"무엇: 보기 / 보기\", and no more than three items." },
  { id: "either-or", text: "When a finding needs the founder's judgment, end with one question with two options (\"A 때문인가요, 아니면 B 때문인가요?\")." },
  // 한 차례에 같은 말 한 번 — 코드(lib/talk/repeat-blocks.ts dropRepeatedSentences)가 확정 답에서 거르고, 이 줄은 덧붙임(2026-12-13 운영 '띄울게요' → '정리했어요' · 위생교육 두 번 · scripts/rule-one-turn-no-repeat.test.ts)
  { id: "once", text: "Say each thing once per turn. What you write after a tool result continues what you wrote before calling it: never repeat a fact or sentence you already wrote in this turn, and do not say both that you will show something and that you have shown it." },
  // 이 차례 카드는 글 모두의 아래 — 코드(lib/talk/card-said-where.ts cardSaidWhere)가 확정 답에서 고치고, 이 줄은 덧붙임(2026-12-13 운영 '카페 영업신고 서류는 위에 띄운 카드에 정리해 두었어요' · scripts/rule-card-said-where.test.ts 16)
  { id: "cardWhere", text: "A card you make in this turn appears below all of your text in this turn. Never say it is above or was shown earlier; just call it '카드'. Say '위' only for a card from an earlier turn." },
];
export const replyStyleText = () => `Reply shape. ${REPLY_STYLE_RULES.map((rule) => rule.text).join(" ")}`;

/* ───────── 화면 — 말풍선마다 굵게 한 번 ───────── */
export type BoldPiece = { text: string; bold?: true };
export function boldOnce(text: string): BoldPiece[] {
  const match = /\*\*([^*\n]+?)\*\*/.exec(text);
  const strip = (part: string) => part.replace(/\*\*([^*\n]+?)\*\*/g, "$1");
  if (!match) return [{ text: strip(text) }];
  const before = text.slice(0, match.index), after = strip(text.slice(match.index + match[0].length));
  return [...(before ? [{ text: before }] : []), { text: match[1], bold: true as const }, ...(after ? [{ text: after }] : [])];
}

/* ───────── 엔진 — 예전 값 다시 씀 ───────── */
/** 받침이 있으면 '은', 없으면 '는'(한글이 아니면 '은') */
const topic = (word: string) => { const code = word.trim().at(-1)?.charCodeAt(0) ?? 0; return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 === 0 ? "는" : "은"; };
export function reusedLine(names: readonly string[]): string {
  const list = [...new Set(names)].slice(0, 4).join(" · ");
  return `(전에 말씀하신 ${list}${topic(list)} 그대로 쓸게요)`;
}
/** 카드 값 가운데 짐작이 아니고 이번 말에 나오지 않은 값의 이름 */
export function reusedFromRows(rows: ReadonlyArray<{ label: string; value: string; guess?: boolean }>, message: string): string[] {
  const said = message.replace(/\s+/g, "");
  return rows.filter((row) => !row.guess && row.value.trim() && !said.includes(row.value.replace(/\s+/g, ""))).map((row) => row.label);
}
/** 차례 끝 — 다시 쓴 값이 있는데 AI 가 '그대로 쓸게요'를 말하지 않았으면 붙일 한 줄 */
export function reusedNote(names: readonly string[], said: string): string | null {
  if (!names.length || /그대로\s*쓸게요/.test(said)) return null;
  return reusedLine(names);
}
