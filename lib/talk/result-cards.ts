import { shareableUrl } from "../agent/run/net-guard";
import { STATUS_WORDS } from "../agent/status-words";
import { cardBeforeWords, compareCard } from "./compare";
import type { TalkCard } from "./protocol";
import type { TalkTool, TalkToolContext } from "./tools";

/*
 * 맡긴 일의 최종 답 짜임 — 표 카드 · 링크 카드(참고 앱 실측 2026-12-06: 일이 끝나면 표 카드 → 링크 카드(본 페이지) → 맺음 글이 한 차례로 온다).
 * 결과 차례(lib/talk/report.ts)의 AI 에게만 도구 두 개를 준다. 카드 값은 AI 가 짓지 못한다 — 코드가 작업 서버 자료와 견준다:
 *   show_table  표(이름 | 값) — 이미 있는 비교 카드 부품(lib/talk/compare.ts). 줄마다 이름 · 값이 결과 글에 그대로 있어야 남는다. 남은 줄이 둘 미만이면 표 없음(말로).
 *               작업 서버가 이미 비교 카드를 줬으면(work.table) 주지 않는다
 *   show_page   링크 카드 — 그 일이 실제로 방문한 쪽(작업 서버의 run.pages) 가운데 하나만. 주소가 목록과 글자 그대로 같아야 하고, 제목 · 사이트는 작업 서버가 본 것
 * 두 도구 모두 부르면 차례가 끝난다(ends) — 결과 차례는 AI 를 한 번만 부르고(maxSteps 1), 맺음 글은 같은 답 안에서 도구 앞에 쓴다. 화면은 순서를 코드로 지킨다(turnCards).
 * 거절 = 글로 내려앉기: 표가 되지 못하면(줄이 둘 미만 · 입력을 못 읽음) 그 값이 글로 간다(tableWords). 입력을 못 읽은 도구도 차례를 끝낸다(unread) — 걸음 상한 문구가 붙지 않는다
 * 규칙 시험: scripts/talk-result-cards.test.ts
 */
export type WorkPage = { url: string; title: string; host: string };
/** 결과 차례의 카드 자료 — facts: 표 값을 견줄 결과 글 · pages: 방문한 쪽 · table: 작업 서버가 이미 비교 카드를 줬다 */
export type WorkResult = { facts: string; pages: WorkPage[]; table: boolean };
export type TalkPageCard = { kind: "page"; id: string; title: string; line: string; url: string; host: string };

export const RESULT_PAGE_LIMITS = { pages: 8, url: 500, title: 80 } as const;
const flat = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** 받은 주소 하나 — 남에게 보여도 되는 주소만(https 공개 · 해시 뗌 · 인증 같은 쿼리 이름이면 버림). 거르기는 작업 서버와 같은 한 곳: net-guard 의 shareableUrl */
export function cleanPageUrl(raw: unknown): string {
  return shareableUrl(raw, RESULT_PAGE_LIMITS.url);
}

/** 작업 서버가 준 방문한 쪽 — 모양이 맞는 것만 · 같은 주소는 한 번(처음 것) · 최근 몇 개 */
export function cleanPages(raw: unknown): WorkPage[] {
  const seen = new Set<string>();
  const list = (Array.isArray(raw) ? raw : []).flatMap((item): WorkPage[] => {
    if (!item || typeof item !== "object") return [];
    const one = item as Record<string, unknown>;
    const url = cleanPageUrl(one.url);
    if (!url || seen.has(url)) return [];
    seen.add(url);
    return [{ url, title: flat(one.title, RESULT_PAGE_LIMITS.title) || hostOf(url), host: hostOf(url) }];
  });
  return list.slice(-RESULT_PAGE_LIMITS.pages);
}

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

/** 링크 카드 — 방문한 쪽 목록에 글자 그대로 든 주소만(없으면 null) */
export function pageCard(url: unknown, pages: readonly WorkPage[], id: string): TalkPageCard | null {
  const page = typeof url === "string" ? pages.find((item) => item.url === url) : undefined;
  return page ? { kind: "page", id, title: page.title, line: page.host, url: page.url, host: page.host } : null;
}

/** 기기 저장 · 서버 기록에서 다시 읽을 때 — 주소 규칙을 다시 본다 */
export function cleanPageCard(raw: Record<string, unknown>): TalkPageCard | null {
  const url = cleanPageUrl(raw.url), id = flat(raw.id, 120);
  if (!url || !id) return null;
  const host = hostOf(url);
  return { kind: "page", id, title: flat(raw.title, RESULT_PAGE_LIMITS.title) || host, line: host, url, host };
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
 * 표가 되지 못했다 = 글로 내려앉는다 — AI 는 지침대로 맺음 한 줄만 썼으므로, 표가 거절되면(줄이 둘 미만 · 입력을 못 읽음) 값이 손님에게 하나도 가지 않는다.
 * 줄이 모두 결과 글과 맞으면 그 줄들을 글 목록(이름: 값)으로, 하나라도 맞지 않으면 작업 서버의 결과 글 그대로. AI 가 지은 값은 글로도 나가지 않는다.
 * 차례 끝에 붙는 줄(turn.tail)로 넘긴다 — 엔진이 AI 말 뒤 새 문단으로 붙이고, 이미 나간 글이면 다시 붙이지 않는다(lib/talk/engine.ts)
 */
export function tableWords(input: Record<string, unknown>, facts: string): string {
  const given = Array.isArray(input.rows) ? input.rows : [];
  const rows = given.flatMap((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    const name = flat(row.name, 80), value = flat(row.value, 30);
    return name && value && inFacts(name, facts) && inFacts(value, facts) ? [`${name}: ${value}`] : [];
  });
  return rows.length && rows.length === given.length ? rows.join("\n") : flat(facts, 600);
}
function tableAsWords(context: TalkToolContext, input: Record<string, unknown>) {
  const work = context.workResult;
  if (!work || work.table || !context.turn) return;
  const words = tableWords(input, work.facts);
  if (words) context.turn.tail = [...(context.turn.tail ?? []), words];
}

/** 결과 차례 AI 에게 주는 자료 · 규칙 — 방문한 쪽 목록(이 주소들만 링크 카드가 된다) */
export function resultCardState(work: WorkResult): string[] {
  return [
    ...(work.pages.length ? ["방문한 쪽(링크 카드는 이 주소 가운데서만):", ...work.pages.map((page, index) => `${index + 1}. ${page.title} — ${page.url}`)] : ["방문한 쪽: 없음 — 링크 카드를 내지 않는다"]),
    `Result cards: ${work.table ? "a comparison table is already shown - do not call show_table." : "if the result has two or more items with a value each (prices, times, amounts), call show_table with those rows copied exactly from the result above (no other rows or values)."}${work.pages.length ? " Call show_page once with the one visited page that best shows the answer (its address exactly as listed)." : ""}`,
    "Write your words first in the same reply, then call the card tools: the cards appear above your words, so do not list the rows again - say only the closing line (what you did not do, e.g. you did not buy anything, and what they can ask next).",
  ];
}

/** 이 카드는 같은 AI 차례의 말보다 먼저 놓고, 표 → 링크 순서다(참고 앱 실측 2026-12-06) */
const RANK: Partial<Record<TalkCard["kind"], number>> = { compare: 0, page: 1 };
export function turnCards(cards: readonly TalkCard[]): { before: TalkCard[]; after: TalkCard[] } {
  const before = cards.filter(cardBeforeWords).map((card, index) => ({ card, index })).sort((a, b) => (RANK[a.card.kind] ?? 9) - (RANK[b.card.kind] ?? 9) || a.index - b.index).map((item) => item.card);
  return { before, after: cards.filter((card) => !cardBeforeWords(card)) };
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
    unread: (context) => tableAsWords(context, {}),
    async run(context, input, callId) {
      const work = context.workResult;
      if (!work || work.table) return { status: "refused", error: "no table for this turn" };
      const card = tableCard(input, work.facts, `table-${callId}`);
      if (!card) { tableAsWords(context, input); return { status: "refused", error: "fewer than two rows matched the job result - shown as words instead" }; }
      context.emit({ type: "card", card });
      return { status: "shown", rows: card.compare.rows.length };
    },
  },
  {
    name: "show_page", status: "ready", activity: STATUS_WORDS.command, ends: true,
    available: (context) => Boolean(context.workResult?.pages.length),
    when: "the finished job visited a page that shows the answer",
    description: "Show a link card for one page the job actually visited. Pass `url` exactly as it appears in the visited pages list - any other address is refused. The card's title comes from the page itself.",
    input_schema: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
    unread: () => {},
    async run(context, input, callId) {
      const card = pageCard(input.url, context.workResult?.pages ?? [], `page-${callId}`);
      if (!card) return { status: "refused", error: "that address is not one of the visited pages" };
      context.emit({ type: "card", card });
      return { status: "shown" };
    },
  },
];
