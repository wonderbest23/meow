import { STATUS_WORDS } from "../agent/status-words";
import { groundNumbers, numberBookOf } from "../agent/run/number-guard";
import { bubbleParts, normalizeParts } from "./bubbles";
import { cardBeforeWords, compareCard, COMPARE_LIMITS } from "./compare";
import type { TalkCard } from "./protocol";
import type { TalkTool } from "./tools";

/*
 * 맡긴 일의 최종 답 짜임 — 표 카드 → 링크 카드 → 맺음 글(참고 앱 실측 2026-12-06: 일이 끝나면 이 셋이 한 차례로 온다). 링크 카드는 AI 도구가 아니라 코드가 놓는다(lib/talk/result-link.ts).
 * 결과 차례(lib/talk/report.ts)의 AI 에게만 도구 하나를 준다. 카드 글자는 AI 가 쓰지 못한다 — 코드가 작업 서버 결과 글에서 놓는다:
 *   show_table  표(이름 | 값) — 이미 있는 비교 카드 부품(lib/talk/compare.ts). AI 는 값을 한 글자도 쓰지 않는다: 코드가 결과 글을 줄로 나눠 번호를 붙여 주고, AI 는 줄 번호만 고른다(입력칸은 lines 뿐).
 *               이름 · 값 가르기 · 제목 · 열 이름은 코드. 모르는 번호 · 중복 · 둘 미만 · 표 줄이 아닌 줄 · 길이 넘는 줄이면 표 없음(글자 대조를 덧대지 않는다 — 대조 네 번 FAIL 뒤 구조를 바꿈)
 *               표 줄(tableRow) = (이름, 값) 둘 다 있고 값은 숫자 낱말 덩어리(+ 괄호 묶음)로 끝난다. 값 뒤에 문장이 이어지거나('… 하락했고') 값 끝에 조사가 붙으면('…원으로') 표 줄이 아니다
 *               (운영 실제 AI 시험 2026-12-06: 이름 없는 값 · '28.9원(-2.14%) 하락했고' 같은 조각이 표에 나감). AI 자료의 그런 줄에는 '표 줄 아님' 표시를 붙인다
 *               작업 서버가 이미 비교 카드를 줬으면(work.table) 주지 않는다
 * 방문한 주소는 어디에도 없다 — 작업 서버가 적지 않고(runner.ts), 상태 응답 · AI 자료 · 카드 · 화면 어디로도 가지 않는다(주소에 인증 값이 섞일 수 있다 — 대조 2회 FAIL).
 *   링크 카드의 주소는 방문 주소가 아니라 그 일의 사이트 첫 화면 주소 하나(경로 · 쿼리 · 해시 없음)다.
 * 도구를 부르면 차례가 끝난다(ends) — 결과 차례는 AI 를 한 번만 부르고(maxSteps 1), 맺음 글은 같은 답 안에서 도구 앞에 쓴다. 입력을 못 읽은 도구도 차례를 끝낸다(unread — 걸음 상한 문구 없음).
 * 내려앉기: 표가 나가지 않았고(안 부름 · 거절 · 입력 못 읽음) 결과 글의 숫자가 AI 말에 없으면 작업 서버 결과 글을 덧붙인다(resultSaid — 엔진의 ensure). 값이 손님에게 반드시 간다.
 * 규칙 시험: scripts/talk-result-cards.test.ts
 */
/**
 * 결과 차례의 카드 자료 — facts: 표 값을 견줄 결과 글 · table: 작업 서버가 이미 비교 카드를 줬다
 * known: 맺음 글의 숫자 대조에만 함께 쓰는 글(손님 부탁 · 이미 보인 비교 카드 · 제한 줄) — 표 카드 · 내려앉기는 facts 에서만
 */
export type WorkResult = { facts: string; table: boolean; known?: string };

const flat = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** 결과 글을 줄로 — 문장 끝 · 쉼표(뒤에 띄어쓰기 — 숫자 사이 쉼표는 아니다) · 가운뎃점 · 줄바꿈에서 가른다. 줄마다 결과 글의 연속된 부분 글자 그대로 */
export const RESULT_LINES_MAX = 20;
export function resultLines(facts: string): string[] {
  return facts.split(/[.!?。](?=\s|$)|[,、;](?=\s)|\s·\s|\n/u).map((line) => line.trim()).filter(Boolean).slice(0, RESULT_LINES_MAX);
}

/** 표 카드의 고정 문구 — AI 가 쓰지 않는다(숫자 없음) */
export const RESULT_TABLE_WORDS = { title: "찾은 결과", columns: ["항목", "값"] } as const;
const NUMBER_WORD = /^[-−+]?\p{Nd}/u;
/** 값 낱말 끝에 붙어 문장을 잇는 조사 · 어미 — 값이 아니라 문장의 일부라는 표시('2,510원으로' · '10%가' · '2건을' · '1,000원이고 …') */
const VALUE_TAIL = /(?:으로|에서|에게|이나|했고|하고|이고|이며|이|가|을|를|은|는|에|와|과)$/u;
/** 괄호 묶음 — 값에 붙는 덧말('1,320.60원(하나은행 매매기준율)' · '2,510원 (할인가)')은 띄어쓰기가 있어도 한 덩어리 */
const GROUP = /\([^()]*\)/g;
const ONLY_GROUP = /^\([^()]*\)$/;
/**
 * 표 줄 — 한 줄을 (이름, 값)으로. 코드가 가른다. 낱말은 띄어쓰기로 나누되 괄호 묶음은 한 덩어리.
 *   값 = 마지막 숫자 낱말(바로 앞 낱말들도 숫자로 시작하면 거기서부터 — "3시간 20분" · "1달러당 1,320.60원") + 그 뒤의 괄호 묶음뿐. 이름 = 그 앞.
 *   줄 끝의 맺음말(…이에요 · …입니다 · …이고)과 이름 끝의 쌍점은 뗀다 — 떼기만 하므로 이름 · 값은 그 줄의 연속된 부분 글자다.
 * 표 줄이 아니면 null: 숫자 낱말 없음 · 이름 없음 · 값 뒤에 괄호 묶음 아닌 낱말이 있음(문장이 이어짐) · 값 낱말이 조사 · 어미로 끝남 · 괄호가 짝이 안 맞음 · 길이 넘음(비교 카드 부품이 자를 글자)
 */
export function tableRow(line: string): { name: string; value: string } | null {
  const body = line.trim().replace(/(?:이에요|예요|입니다|이었어요|였어요|이고|이며)$/u, "");
  const words = [...body.matchAll(/(?:\([^()]*\)|[^\s()])+|[()]/gu)].map((hit) => ({ text: hit[0], at: hit.index ?? 0, core: hit[0].replace(GROUP, "") }));
  const last = words.findLastIndex((word) => NUMBER_WORD.test(word.text));
  if (last < 0 || words.slice(last + 1).some((word) => !ONLY_GROUP.test(word.text))) return null;
  let at = last;
  while (at > 0 && NUMBER_WORD.test(words[at - 1]!.text)) at -= 1;
  if (words.slice(at, last + 1).some((word) => VALUE_TAIL.test(word.core) || /[()]/.test(word.core))) return null;
  const start = words[at]!.at;
  const name = body.slice(0, start).trim().replace(/[:：=]$/u, "").trim(), value = body.slice(start).trim();
  return /\p{L}/u.test(name) && value && name.length <= COMPARE_LIMITS.name && value.length <= COMPARE_LIMITS.value ? { name, value } : null;
}

/**
 * 표 카드 — AI 는 줄 번호만 고른다(input.lines). 카드의 글자는 전부 코드가 놓는다: 이름 · 값은 고른 줄에서 가른 그대로, 제목 · 열 이름은 고정 문구.
 * 거절(null): 번호가 정수가 아님 · 없는 번호 · 중복 · 둘 미만 · 표 줄(tableRow)이 아닌 줄이 하나라도 있음 · 비교 카드 부품이 글자를 잘랐음(길이 넘음 — 잘린 숫자가 나가지 않게)
 */
export function tableCard(input: Record<string, unknown>, facts: string, id: string): Extract<TalkCard, { kind: "compare" }> | null {
  const lines = resultLines(facts), picked = Array.isArray(input.lines) ? input.lines : [];
  if (picked.length < 2 || new Set(picked).size !== picked.length || !picked.every((n) => Number.isInteger(n) && n >= 1 && n <= lines.length)) return null;
  const rows = picked.map((n) => tableRow(lines[(n as number) - 1]!));
  if (rows.some((row) => !row)) return null;
  const card = compareCard({ title: RESULT_TABLE_WORDS.title, line: "", columns: [...RESULT_TABLE_WORDS.columns], rows, items: [] }, id);
  return card && card.compare.rows.length === rows.length && card.compare.rows.every((row, index) => row.name === rows[index]!.name && row.value === rows[index]!.value) ? card : null;
}

/**
 * 내려앉기 — 차례 끝에 엔진이 부른다(ensure). 표가 나가지 않았고 결과 글의 숫자 가운데 AI 말에 없는 것이 있으면 작업 서버 결과 글을 그대로 돌려준다(덧붙일 줄).
 * AI 가 지은 값은 쓰지 않는다. 표가 나갔거나(카드가 값을 보인다) 작업 서버 비교 카드가 있으면 빈 글
 */
export function resultSaid(work: WorkResult): (said: string, cards: number) => string {
  const numbers = (text: string) => text.normalize("NFKC").replace(/(\d),(?=\d)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? [];
  return (said, cards) => {
    if (work.table || cards > 0) return "";
    const told = new Set(numbers(said));
    return numbers(work.facts).some((value) => !told.has(value)) ? flat(work.facts, 600) : "";
  };
}

/** AI 자료에서 표 줄이 아닌 줄 끝에 붙는 표시 — 번호는 그대로 두고(고르는 번호가 바뀌지 않게) 고르면 안 되는 줄만 알린다 */
export const RESULT_NOT_ROW = "(표 줄 아님)";

/**
 * 맺음 글의 숫자 대조 — 결과 차례 AI 의 말에서 결과 글에 없는 숫자가 든 줄을 뺀다(lib/agent/run/number-guard.ts · 판정은 코드).
 * 결과 글은 작업 서버가 이미 화면 글과 대조한 글이다(runner.ts) — 그래서 맺음 글의 숫자도 화면에 있던 수만 남는다. 뺀 값은 내려앉기(resultSaid)가 결과 글로 다시 싣는다.
 * work.known(손님 부탁 · 이미 보인 비교 카드 · 제한 줄)의 숫자도 확인된 수다 — 작업 서버가 대조해 보낸 자료이거나 손님 말이다.
 * 엔진은 이 차례의 AI 글을 흘려보내지 않고 모았다가 이것을 거친 뒤 낸다(lib/talk/engine.ts guard)
 */
export function groundedSaid(work: WorkResult): (said: string) => string {
  const book = numberBookOf(work.facts, work.known);
  return (said) => groundNumbers(said, book, { note: false }).text;
}

/** 결과 차례 AI 에게 주는 자료 · 규칙 — 번호 붙은 결과 줄(표는 이 번호로만 고른다). 주소는 주지 않는다 */
export function resultCardState(work: WorkResult): string[] {
  if (work.table) return ["Result cards: a comparison table is already shown - do not call show_table."];
  const lines = resultLines(work.facts);
  if (lines.length < 2) return [];
  return [
    "결과 줄(표는 이 번호로만 고른다):", ...lines.map((line, index) => `[${index + 1}] ${line}${tableRow(line) ? "" : ` ${RESULT_NOT_ROW}`}`),
    `Result cards: if two or more of the numbered lines above are items with a value each (prices, times, amounts), call show_table with \`lines\` = the numbers of those lines only. Lines marked ${RESULT_NOT_ROW} are not table rows (no value, or the value runs on into a sentence) - never pick them; picking one shows no table. You do not write the table's text - the code builds it from the lines.`,
    `If you call show_table, write your words first in the same reply: the table appears above your words, so do not list the rows again - say the closing line (what you did not do, e.g. you did not buy anything, and what they can ask next), plus any number from a ${RESULT_NOT_ROW} line the customer needs (e.g. the change since yesterday) in one short sentence. If you do not call it, say the values in your words.`,
  ];
}

/**
 * 같은 AI 차례 안의 카드 자리 — 표(비교) 카드는 말보다 먼저(표 → 말). 그 밖의 카드는 말 뒤.
 * 링크 카드(lib/talk/result-link.ts)는 표가 있으면 표 바로 뒤 · 말 앞(표 → 링크 → 맺음 글), 표가 없으면 말 뒤(답 글 → 링크) — 참고 앱 실측 순서. 서버가 낸 차례와 상관없이 이 자리에 그린다
 */
/**
 * 놓을 말풍선이 정해진 비교 카드(compare.after — 가격 비교 차례: 코드가 쓴 첫 줄 → 카드 → 찾은 수 · 주의 · 다음 길, 2026-12-09 점검 5차 F)는 그 말풍선 바로 아래(at: 말풍선 번호 → 카드).
 * 그 말풍선이 아직 없으면(흐르는 중) 말 뒤 — 첫 줄이 오면 그 아래로 올라간다. 맡긴 일의 결과 표(after 없음)는 예전 그대로 말 앞(참고 앱 실측).
 * bubbles: 그 차례의 말풍선 글(화면에 그리는 그대로). 규칙 시험: scripts/rule-price-card-order.test.ts
 */
const anchorKey = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, "");
export function turnCards(cards: readonly TalkCard[], bubbles: readonly string[] = []): { before: TalkCard[]; after: TalkCard[]; at: Map<number, TalkCard[]> } {
  const at = new Map<number, TalkCard[]>(), floating: TalkCard[] = [];
  const anchored = (card: TalkCard) => card.kind === "compare" && Boolean(card.compare.after);
  for (const card of cards.filter(anchored)) {
    const want = anchorKey((card as Extract<TalkCard, { kind: "compare" }>).compare.after!);
    const index = bubbles.findIndex((bubble) => anchorKey(bubble).startsWith(want));
    if (index >= 0) at.set(index, [...(at.get(index) ?? []), card]); else floating.push(card);
  }
  const free = cards.filter((card) => !anchored(card));
  const tables = free.filter(cardBeforeWords), links = free.filter((card) => card.kind === "link"), rest = free.filter((card) => !cardBeforeWords(card) && card.kind !== "link");
  return tables.length ? { before: [...tables, ...links], after: [...floating, ...rest], at } : { before: [], after: [...floating, ...rest, ...links], at };
}

/**
 * 한 차례 글 안에서 카드가 그려지는 자리 — 글자 위치로(turnCards 와 같은 판정 · 말풍선은 bubbleParts 그대로). 말 앞 카드 0 · 말풍선 아래 카드는 그 말풍선 끝 · 말 뒤 카드는 글 끝.
 * 이 위치보다 앞에서 시작한 문장의 아래, 이 위치부터 시작한 문장의 위에 카드가 있다. 카드가 어디 있는지 말하는 문장 거르기(lib/talk/card-said-where.ts)가 쓴다
 */
export function cardPlaces(cards: readonly TalkCard[], text: string): Map<TalkCard, number> {
  const cuts = [...normalizeParts(bubbleParts(text), text.length), text.length];
  const pieces: Array<{ text: string; end: number }> = [];
  let from = 0;
  for (const cut of cuts) {
    const piece = text.slice(from, cut).replace(/^\s*\n|\s+$/g, "").trim();
    if (piece) pieces.push({ text: piece, end: cut });
    from = cut;
  }
  const split = turnCards(cards, pieces.map((piece) => piece.text));
  const places = new Map<TalkCard, number>();
  for (const card of split.before) places.set(card, 0);
  for (const [index, list] of split.at) for (const card of list) places.set(card, pieces[index]?.end ?? text.length);
  for (const card of split.after) places.set(card, text.length);
  return places;
}

export const RESULT_CARD_TOOLS: TalkTool[] = [
  {
    name: "show_table", status: "ready", activity: STATUS_WORDS.command, ends: true,
    available: (context) => Boolean(context.workResult) && context.workResult!.table !== true,
    when: "the finished job's result has two or more items with a value each",
    description: "Show the job's result as a table card. Pass only `lines`: the numbers of the numbered result lines that are items with a value (two or more, each once). The code builds the table from those lines - you cannot write names, values, a title or column names.",
    input_schema: { type: "object", properties: { lines: { type: "array", items: { type: "integer" }, minItems: 2, maxItems: 10 } }, required: ["lines"] },
    unread: () => {},
    async run(context, input, callId) {
      const work = context.workResult;
      if (!work || work.table) return { status: "refused", error: "no table for this turn" };
      const card = tableCard(input, work.facts, `table-${callId}`);
      if (!card) return { status: "refused", error: "those line numbers do not make a table (unknown or repeated number, fewer than two, or a line without a value) - the result is told in words instead" };
      context.emit({ type: "card", card });
      return { status: "shown", rows: card.compare.rows.length };
    },
  },
];
