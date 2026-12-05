import { STATUS_WORDS } from "../agent/status-words";
import { cardBeforeWords, compareCard } from "./compare";
import type { TalkCard } from "./protocol";
import type { TalkTool } from "./tools";

/*
 * 맡긴 일의 최종 답 짜임 — 표 카드 → 맺음 글(참고 앱 실측 2026-12-06: 일이 끝나면 표 카드 → 링크 카드 → 맺음 글이 한 차례로 온다. 링크 카드는 이 PR 에서 뺐다 — 다음 PR).
 * 결과 차례(lib/talk/report.ts)의 AI 에게만 도구 하나를 준다. 카드 값은 AI 가 짓지 못한다 — 코드가 작업 서버 결과 글과 견준다:
 *   show_table  표(이름 | 값) — 이미 있는 비교 카드 부품(lib/talk/compare.ts). 줄마다 이름 · 값이 결과 글에 그대로 있어야 남는다. 남은 줄이 둘 미만이면 표 없음.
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
// 숫자로 시작 · 끝나는 값은 더 긴 숫자의 꼬리로 맞지 않게("6,000원" ≠ "16,000원"의 일부)
function inFacts(value: string, facts: string): boolean {
  const needle = norm(value), hay = norm(facts);
  if (!needle) return false;
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    const before = hay[at - 1] ?? "", after = hay[at + needle.length] ?? "";
    if (!(/\d/.test(needle[0]) && /\d/.test(before)) && !(/\d/.test(needle.at(-1)!) && /\d/.test(after))) return true;
  }
  return false;
}

/** 표 카드 — 이름 · 값이 결과 글에 있는 줄만. 둘 미만이면 null */
export function tableCard(input: Record<string, unknown>, facts: string, id: string): Extract<TalkCard, { kind: "compare" }> | null {
  const rows = (Array.isArray(input.rows) ? input.rows : []).flatMap((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    const name = flat(row.name, 80), value = flat(row.value, 30);
    return name && value && inFacts(name, facts) && inFacts(value, facts) ? [{ name, value }] : [];
  });
  if (rows.length < 2) return null;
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
