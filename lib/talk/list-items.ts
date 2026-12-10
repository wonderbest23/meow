/*
 * 번호 목록 줄은 제 줄에 — 손님 글이 되는 한 곳(lib/talk/customer-words.ts customerText)이 모든 답에 쓴다.
 * 2026-12-10 점검 11차 2: "…하시는군요. 1. 어디에서 팔 생각이세요? (…) 2. 가방은 …" — 번호 질문이 되짚기 문장 뒤에 같은 줄로 붙어 한 덩어리 말풍선이 됐고,
 *   가벼운 질문 모양(lib/talk/light-questions.ts — 질문 줄은 줄 첫머리의 '1. ')도 잡히지 않았다(붙은 줄의 '1'을 사실 표시로 읽었다).
 *   옮기는 것: 문장 끝(. ? ! : 또는 닫는 괄호 — 그 앞 글자가 숫자 · 쉼표 · 마침표가 아님) 뒤 빈칸 다음에 오는 'N. ' 가운데, 1부터 이어지는 번호(1 → 2 → 3 …)가 둘 이상인 목록의 것.
 *   옮기지 않는 것: '제1. ' · 3.5배 · 2026. 12. 10. · '제36조 제1항' · 번호가 하나뿐 · 1로 시작하지 않는 번호. 같은 글을 다시 넣어도 같다.
 * 규칙 시험: scripts/rule-numbered-items-own-line.test.ts
 */
const ITEM = /(?:(?<=^|\n)[ \t]*|(?<=[^\d\s,.][.!?。:)）])[ \t]+)(\d{1,2})\.(?=[ \t]+\S)/g;

export function numberedItemsOnOwnLines(text: string): string {
  if (!text || !/\d\.[ \t]/.test(text)) return text;
  type Item = { at: number; space: number; n: number; inline: boolean };
  const items: Item[] = [];
  for (const match of text.matchAll(ITEM)) {
    const at = match.index!, inline = at > 0 && text[at - 1] !== "\n";
    items.push({ at, space: match[0].length - match[1]!.length - 1, n: Number(match[1]), inline });
  }
  const moves: Item[] = [];
  let run: Item[] = [];
  const close = () => { if (run.length >= 2) moves.push(...run.filter((item) => item.inline)); run = []; };
  for (const item of items) {
    if (item.n === 1) { close(); run = [item]; }
    else if (run.length && item.n === run.at(-1)!.n + 1) run.push(item);
    else close();
  }
  close();
  let out = text;
  for (const item of moves.sort((a, b) => b.at - a.at)) out = `${out.slice(0, item.at)}\n${out.slice(item.at + item.space)}`;
  return out;
}
