import { INLINE_ITEM, isListLine, LIST_MARK } from "./sentences";
/*
 * 번호 목록 줄은 제 줄에 — 손님 글이 되는 한 곳(lib/talk/customer-words.ts customerText)이 모든 답에 쓴다.
 * 2026-12-10 점검 11차 2: "…하시는군요. 1. 어디에서 팔 생각이세요? (…) 2. 가방은 …" — 번호 질문이 되짚기 문장 뒤에 같은 줄로 붙어 한 덩어리 말풍선이 됐고,
 *   가벼운 질문 모양(lib/talk/light-questions.ts — 질문 줄은 줄 첫머리의 '1. ')도 잡히지 않았다(붙은 줄의 '1'을 사실 표시로 읽었다).
 *   옮기는 것: 문장 끝(. ? ! : 또는 닫는 괄호 — 그 앞 글자가 숫자 · 쉼표 · 마침표가 아님) 뒤 빈칸 다음에 오는 'N. ' 가운데, 1부터 이어지는 번호(1 → 2 → 3 …)가 둘 이상인 목록의 것.
 *   옮기지 않는 것: '제1. ' · 3.5배 · 2026. 12. 10. · '제36조 제1항' · 번호가 하나뿐 · 1로 시작하지 않는 번호. 같은 글을 다시 넣어도 같다.
 * 규칙 시험: scripts/rule-numbered-items-own-line.test.ts
 */

export function numberedItemsOnOwnLines(text: string): string {
  if (!text || !/\d\.[ \t]/.test(text)) return text;
  type Item = { at: number; space: number; n: number; inline: boolean };
  const items: Item[] = [];
  for (const match of text.matchAll(INLINE_ITEM)) {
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

/*
 * 목록 줄의 이름 · 설명 사이 — 'N. 이름: 설명' · '- 이름: 설명' 줄에서 이름이 이미 ': '를 품으면(영화 · 책 제목 '도그 스타: 마지막 희망') 구분 ':' 자리에서 줄을 바꾼다 —
 *   이름이 제 줄 하나를 차지해 어디까지가 이름인지 보인다('2. 도그 스타: 마지막 희망' ↵ '묵직한 SF를 찾을 때 어울려요.').
 * 2026-12-11 점검 29차 22: "2. 도그 스타: 마지막 희망: 묵직한 SF를 찾을 때 어울려요." — 제목 안의 ':'와 구분 ':'가 한 줄에 잇달아 어디까지가 제목인지 읽히지 않았다.
 * 2026-12-11 점검 30차 22: 29차 고침은 구분 ':'를 줄바꿈 앞에 남겨 '3. 헥스: 마녀왕국:' 처럼 이름 줄이 ':'로 끝났다(375pt 화면 '극장판 짱구는 못말려:' / '기기괴괴! 나의 요괴 바캉스:').
 *   구분 ':' 하나는 줄바꿈으로 바뀐다(LIST_NAME_SEPARATOR — 줄이 바뀌어 이름과 설명이 갈리니 쌍점이 할 일이 없다). 이름 속 ':'는 그대로.
 *   손님 글은 빈칸 · 줄바꿈 말고는 글자 · 부호를 바꾸지 않는다(scripts/rule-text-letters-kept.test.ts — 부호까지 견준다) — 이 쌍점 하나만 그 시험의 이름 붙은 예외.
 *   구분은 그 줄의 마지막 ': '. ': '가 하나뿐인 줄 · 목록이 아닌 줄은 그대로, 두 번 해도 같다(바뀐 이름 줄에는 ': '가 하나만 남는다).
 * 2026-12-23 실제 AI 재확인(네일숍 답): "- 하는 법: … 혜택(예: 케어 서비스 추가)을 …" — 괄호 속 '예: '를 구분으로 읽어 '혜택(예' ↵ '케어 서비스 추가)을'로 깨졌다.
 *   구분 쌍점은 이름 바로 뒤의 것이다 — 설명 속 쌍점(둥근 괄호 안 · 끝난 문장 뒤)은 세지 않는다(nameColons). 그렇게 센 ': '가 둘 이상일 때만 그 마지막 것에서 나눈다.
 * 규칙 시험: scripts/rule-list-title-colon.test.ts
 */
/** 이름과 설명을 가르는 것 — 구분 ':' 자리의 줄바꿈(쌍점은 남기지 않는다 · 30차 22) */
export const LIST_NAME_SEPARATOR = "\n";
/** 문장이 끝난 자리 — 맺는 글자(요 · 다 · 죠 · 까) + 마침 부호 + 빈칸. 이름 속 느낌표('기기괴괴! 나의 …')는 문장 끝이 아니다 */
const SENTENCE_DONE = /[요다죠까][.!?]["'”’)）]*[ \t]/;
/** 이름 쪽 ': ' 자리들 — 둥근 괄호 안과 첫 문장이 끝난 뒤의 쌍점은 설명 속 쌍점이라 뺀다 */
export function nameColons(body: string): number[] {
  const end = SENTENCE_DONE.exec(body)?.index ?? body.length;
  const found: number[] = [];
  let depth = 0;
  for (let at = 0; at < end; at++) {
    const letter = body[at];
    if (letter === "(" || letter === "（") depth++;
    else if (letter === ")" || letter === "）") depth = Math.max(0, depth - 1);
    else if (!depth && letter === ":" && body[at + 1] === " ") found.push(at);
  }
  return found;
}
export function listTitleSeparator(text: string): string {
  if (!text || !text.includes(": ")) return text;
  return text.split("\n").map((line) => {
    const match = LIST_MARK.exec(line);
    if (!match) return line;
    const body = line.slice(match[0].length);
    const colons = nameColons(body);
    if (colons.length < 2) return line;
    const at = colons.at(-1)!;
    const name = body.slice(0, at), rest = body.slice(at + 2).trimStart();
    if (!name.trim() || !rest.trim() || isListLine(rest)) return line;
    return `${match[0]}${name}${LIST_NAME_SEPARATOR}${rest}`;
  }).join("\n");
}
