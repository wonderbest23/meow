import { STATUS_WORDS } from "../agent/status-words";
import { cardBeforeWords, compareCard } from "./compare";
import type { TalkCard } from "./protocol";
import type { TalkTool } from "./tools";

/*
 * 맡긴 일의 최종 답 짜임 — 표 카드 → 맺음 글(참고 앱 실측 2026-12-06: 일이 끝나면 표 카드 → 링크 카드 → 맺음 글이 한 차례로 온다. 링크 카드는 이 PR 에서 뺐다 — 다음 PR).
 * 결과 차례(lib/talk/report.ts)의 AI 에게만 도구 하나를 준다. 카드 값은 AI 가 짓지 못한다 — 코드가 작업 서버 결과 글과 견준다:
 *   show_table  표(이름 | 값) — 이미 있는 비교 카드 부품(lib/talk/compare.ts). 줄마다 이름 · 값이 결과 글에서 짝이어야 남는다(이름 뒤 가장 가까운 값). 남은 줄이 둘 미만이거나 제목 · 열 이름에 결과 글에 없는 숫자가 있으면 표 없음.
 *               작업 서버가 이미 비교 카드를 줬으면(work.table) 주지 않는다
 * 방문한 주소는 어디에도 없다 — 작업 서버가 적지 않고(runner.ts), 상태 응답 · AI 자료 · 카드 · 화면 어디로도 가지 않는다(주소에 인증 값이 섞일 수 있다 — 대조 2회 FAIL).
 * 도구를 부르면 차례가 끝난다(ends) — 결과 차례는 AI 를 한 번만 부르고(maxSteps 1), 맺음 글은 같은 답 안에서 도구 앞에 쓴다. 입력을 못 읽은 도구도 차례를 끝낸다(unread — 걸음 상한 문구 없음).
 * 내려앉기: 표가 나가지 않았고(안 부름 · 거절 · 입력 못 읽음) 결과 글의 숫자가 AI 말에 없으면 작업 서버 결과 글을 덧붙인다(resultSaid — 엔진의 ensure). 값이 손님에게 반드시 간다.
 * 규칙 시험: scripts/talk-result-cards.test.ts
 */
/** 결과 차례의 카드 자료 — facts: 표 값을 견줄 결과 글 · table: 작업 서버가 이미 비교 카드를 줬다 */
export type WorkResult = { facts: string; table: boolean };

const flat = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

// 띄어쓰기는 한 칸으로 · 따옴표 · 괄호 · 가운뎃점은 띄어쓰기로 · 숫자 사이 쉼표는 지운다("2,510원" = "2510원")
const norm = (value: string) => value.toLowerCase().replace(/(\d),(?=\d)/g, "$1").replace(/["'“”‘’()[\]·]/g, " ").replace(/\s+/g, " ").trim();
// 숫자로 시작 · 끝나는 값은 더 긴 숫자의 꼬리로 맞지 않게("6,000원" ≠ "16,000원"의 일부) — needle · hay 는 norm 을 거친 글. 찾은 자리마다(from 부터)
function* found(needle: string, hay: string, from = 0): Generator<number> {
  if (!needle) return;
  for (let at = hay.indexOf(needle, from); at >= 0; at = hay.indexOf(needle, at + 1)) {
    const before = hay[at - 1] ?? "", after = hay[at + needle.length] ?? "";
    if (!(/\d/.test(needle[0]) && /\d/.test(before)) && !(/\d/.test(needle.at(-1)!) && /\d/.test(after))) yield at;
  }
}
const inFacts = (value: string, facts: string) => !found(norm(value), norm(facts)).next().done;
/** 글에 든 숫자가 전부 결과 글에 있는가(제목 · 열 이름 — AI 가 쓴 글에 지은 숫자가 끼지 못한다). 숫자가 없으면 참 */
const numbersInFacts = (text: string, facts: string) => (norm(text).match(/\d+(?:\.\d+)?/g) ?? []).every((value) => inFacts(value, facts));
/** 이름과 값 사이 — 이보다 멀거나 문장이 끝나거나 다른 숫자 · 다른 줄의 이름이 끼면 짝이 아니다 */
const PAIR_GAP = 40;
/**
 * 이름 · 값이 결과 글에서 짝인가 — 이름이 나온 자리 바로 뒤 가장 가까운 값이 이 값일 때만("A마트 2,510원, B마트 3,000원"에서 A마트 — 3,000원은 짝이 아니다).
 * 이름과 값이 따로따로 글에 있다는 것만으로는 남기지 않는다. others: 같은 표의 다른 줄 이름
 */
function pairedInFacts(name: string, value: string, facts: string, others: readonly string[]): boolean {
  const hay = norm(facts), head = norm(name), tail = norm(value), rest = others.map(norm).filter((other) => other && other !== head);
  for (const at of found(head, hay)) {
    const start = at + head.length;
    for (const hit of found(tail, hay, start)) {
      const between = hay.slice(start, hit);
      if (between.length > PAIR_GAP) break;
      if (!/\d|[.!?。](\s|$)/.test(between) && !rest.some((other) => between.includes(other))) return true;
    }
  }
  return false;
}

/**
 * 표 카드 — 카드에 실리는 글자 값은 전부 결과 글에서 온다(한 함수):
 *   줄      이름 · 값이 결과 글에서 짝일 때만 남는다(pairedInFacts). 남은 줄이 둘 미만이면 null
 *   제목 · 열 이름   숫자가 들었으면 그 숫자가 결과 글에 있어야 한다 — 아니면 표 없음(null · 결과 글로 내려앉는다)
 *   한 줄(line)     결과 글에 그대로 있을 때만
 */
export function tableCard(input: Record<string, unknown>, facts: string, id: string): Extract<TalkCard, { kind: "compare" }> | null {
  const given = (Array.isArray(input.rows) ? input.rows : []).map((item) => { const row = (item ?? {}) as Record<string, unknown>; return { name: flat(row.name, 80), value: flat(row.value, 30) }; });
  const names = given.map((row) => row.name);
  const rows = given.filter((row) => row.name && row.value && pairedInFacts(row.name, row.value, facts, names));
  if (rows.length < 2) return null;
  const labels = [input.title, ...(Array.isArray(input.columns) ? input.columns : [])].map((label) => flat(label, 200));
  if (!labels.every((label) => numbersInFacts(label, facts))) return null;
  const line = flat(input.line, 200);
  return compareCard({ ...(typeof input.emoji === "string" ? { emoji: input.emoji } : {}), title: input.title, line: line && inFacts(line, facts) ? line : "", columns: input.columns, rows, items: [] }, id);
}

/**
 * 내려앉기 — 차례 끝에 엔진이 부른다(ensure). 표가 나가지 않았고 결과 글의 숫자 가운데 AI 말에 없는 것이 있으면 작업 서버 결과 글을 그대로 돌려준다(덧붙일 줄).
 * AI 가 지은 값은 쓰지 않는다. 표가 나갔거나(카드가 값을 보인다) 작업 서버 비교 카드가 있으면 빈 글
 */
export function resultSaid(work: WorkResult): (said: string, cards: number) => string {
  const numbers = (text: string) => text.replace(/(\d),(?=\d)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? [];
  return (said, cards) => {
    if (work.table || cards > 0) return "";
    const told = new Set(numbers(said));
    return numbers(work.facts).some((value) => !told.has(value)) ? flat(work.facts, 600) : "";
  };
}

/** 결과 차례 AI 에게 주는 규칙 — 표만(주소는 주지 않는다) */
export function resultCardState(work: WorkResult): string[] {
  return [
    `Result cards: ${work.table ? "a comparison table is already shown - do not call show_table." : "if the result has two or more items with a value each (prices, times, amounts), call show_table with those rows copied exactly from the result above (no other rows or values)."}`,
    ...(work.table ? [] : ["If you call show_table, write your words first in the same reply: the table appears above your words, so do not list the rows again - say only the closing line (what you did not do, e.g. you did not buy anything, and what they can ask next). If you do not call it, say the values in your words."]),
  ];
}

/** 이 카드는 같은 AI 차례의 말보다 먼저 놓는다(표 → 말). 그 밖의 카드는 말 뒤 */
export function turnCards(cards: readonly TalkCard[]): { before: TalkCard[]; after: TalkCard[] } {
  return { before: cards.filter(cardBeforeWords), after: cards.filter((card) => !cardBeforeWords(card)) };
}

export const RESULT_CARD_TOOLS: TalkTool[] = [
  {
    name: "show_table", status: "ready", activity: STATUS_WORDS.command, ends: true,
    available: (context) => Boolean(context.workResult) && context.workResult!.table !== true,
    when: "the finished job's result has two or more items with a value each",
    description: "Show the job's result as a table card (name | value). Copy every row exactly from the job result you were given - rows whose name or value is not in the result are dropped, and fewer than two rows shows nothing. Keep the title short (a noun phrase, e.g. 무선청소기 최저가) and the two column names short.",
    input_schema: { type: "object", properties: {
      title: { type: "string" }, emoji: { type: "string", description: "one emoji for the title, optional" },
      columns: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 2 },
      rows: { type: "array", items: { type: "object", properties: { name: { type: "string" }, value: { type: "string" } }, required: ["name", "value"] }, maxItems: 10 },
    }, required: ["title", "columns", "rows"] },
    unread: () => {},
    async run(context, input, callId) {
      const work = context.workResult;
      if (!work || work.table) return { status: "refused", error: "no table for this turn" };
      const card = tableCard(input, work.facts, `table-${callId}`);
      if (!card) return { status: "refused", error: "fewer than two rows matched the job result - the result is told in words instead" };
      context.emit({ type: "card", card });
      return { status: "shown", rows: card.compare.rows.length };
    },
  },
];
