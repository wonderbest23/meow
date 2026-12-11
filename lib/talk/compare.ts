import { plainRowLatin } from "./customer-words";
import type { TalkCard } from "./protocol";

/*
 * 비교 카드의 자료 — 참고 앱이 쿠팡 일에서 낸 '비교 카드'(명세 16 §2 · 캡처 16-3): 이모지 + 제목 · 설명 · 표(머리 둘 + 줄마다 이름 · 값, 1등 줄만 굵게) · 상품 줄(사진 · 번호 이모지 + 이름 · 가격 · 배송 · ›).
 * 카드 값은 AI 의 말이 아니라 작업 서버가 준 자료(run.result.compare)에서 이 파일이 만든다. 받은 자료는 믿지 않는다:
 *   글은 줄바꿈을 띄어쓰기로 바꾸고 길이를 자른다 · 상품 주소 · 그림 주소는 https 만(사용자 정보가 든 주소는 버린다) · 줄 수 상한 · 이모지 칸은 이모지 하나만
 *   상품 줄은 주소와 그림이 다 있을 때만(참고 앱은 상품 줄마다 사진과 › 가 있다 — 사진 없는 줄 모양은 실측이 없다)
 * 화면: components/talk-compare-card.tsx · 규칙 시험: scripts/talk-compare-card.test.ts · 화면 규칙 ⑲
 */
export type TalkCompareRow = { name: string; value: string };
/** image 가 없으면(https 그림이 아니면) 사진 자리에 번호 이모지 칸(components/talk-compare-card — 값은 lib/talk/cards-rest-values.json compare) */
/** source: 출처 사이트 이름(가격 비교 줄 — 가격 sub 와 따로 제 줄에 · 2026-12-09 점검 5차 G) */
/** reviews: 출처 페이지가 올린 후기 수 · pick: 믿을 수 있는 픽의 이유 한 줄(있으면 그 줄이 픽 — 첫 줄에만 · lib/providers/rank.ts 가 정한다) */
/** kind: 이 줄의 종류 이름(서비스 표의 종류 — 종류가 둘 이상 섞인 카드에만 · lib/providers/tools.ts priceCompareCard). 화면은 무리 첫 줄 위에 그 이름 한 줄(kindHeadAt) */
/** branches: 한 업체의 지점들을 합친 줄(픽이 그 업체 — lib/providers/rank.ts brandRows · 30차 10)의 지점마다 이름 · 출처 주소. 화면은 이름 · 값 아래 지점 줄(누르면 그 지점 출처)로 그린다 */
export type TalkCompareBranch = { name: string; url: string };
export type TalkCompareItem = { name: string; sub: string; url: string; image?: string; source?: string; reviews?: number; pick?: string; kind?: string; branches?: TalkCompareBranch[] };
/** after: 이 카드를 놓을 말풍선의 첫머리(같은 차례 글) — 있으면 그 말풍선 바로 아래, 없으면 말 앞(lib/talk/result-cards.ts turnCards) */
export type TalkCompare = { emoji?: string; title: string; line: string; columns: [string, string]; rows: TalkCompareRow[]; items: TalkCompareItem[]; after?: string };

export const COMPARE_LIMITS = { title: 60, line: 200, column: 12, rows: 10, items: 5, name: 80, value: 30, sub: 60, url: 500, source: 60, after: 200, pick: 40, reviews: 10_000_000, kind: 30 } as const;
/** 믿을 수 있는 픽 표시 말 · 줄의 '후기 N개' — 글은 data/providers/trusted-pick.json 한 곳 */
export { PICK_TEXT, reviewsText } from "../providers/rank";
import { oneVatBasis, rankRows } from "../providers/rank";
import { cardHelperLine } from "./card-text";
/** 카드 설명 줄에서 되풀이 도움 마디(' · '로 나뉜 '누르면 출처 페이지로 가요' · 'n개 항목' 따위 — data/talk/card-text.json)를 뺀다. 작업 서버 · 옛 대화 기록의 줄도 같은 문 */
export const plainCardLine = (line: string) => line.split(" · ").filter((part) => !cardHelperLine(part)).join(" · ");
/**
 * 대화 안 표 카드에는 상품 줄을 셋까지만 — 상품 줄이 있으면 맨 아래 흰 알약 [모두 보기] → 앱 안 새 화면(큰 표 + 두 칸 격자, 상품 전부 · components/talk-compare-all.tsx).
 * 참고 앱 실측(2026-12-06 측정 폴더 02 · 08: 상품 넷 → 카드에 셋 + [모두 보기], 표만 있는 카드에는 [모두 보기] 없음). 규칙 시험: scripts/talk-compare-all.test.ts
 */
export const COMPARE_CARD_ITEMS = 3;
export const COMPARE_ALL_TEXT = { open: "모두 보기", back: "대화로 돌아가기" } as const;
/**
 * 카드 자료의 줄 수(상품 줄, 없으면 표 줄) — 화면 글로는 쓰지 않는다(2026-12-11 사장님: 'n개 항목' 줄은 줄을 보면 아는 쓸데없는 문구 — 카드 글 규칙 data/talk/card-text.json).
 * 카드 표식(data-talk-compare-total)으로만 남겨 화면 규칙이 [모두 보기]가 자료 전부를 보이는지 잰다(scripts/ui-rules.d/compare-all.mjs)
 */
export const compareTotal = (compare: Pick<TalkCompare, "items" | "rows">) => compare.items.length || compare.rows.length;
/**
 * [모두 보기]가 있는가 — 상품 줄이 있고, 새 화면이 카드보다 더 보여 줄 때만: 카드에 다 안 들어간 줄(넷 이상) · 큰 표(표 줄) · 큰 그림(사진).
 * 표도 사진도 없는 줄 셋 이하 카드(가격 비교 — lib/providers/tools.ts)는 이미 다 보여서 알약이 없다(2026-12-09 점검 2차: 1곳뿐인데 [모두 보기]). 규칙 시험: scripts/rule-price-seed-sources.test.ts
 */
export const compareHasAll = (compare: Pick<TalkCompare, "items"> & Partial<Pick<TalkCompare, "rows">>) =>
  compare.items.length > 0 && (compare.items.length > COMPARE_CARD_ITEMS || (compare.rows?.length ?? 0) > 0 || compare.items.some((item) => Boolean(item.image)));
/**
 * 종류 이름 줄 — 종류가 섞인 카드(줄에 kind 가 있다)에서 무리 첫 줄이면 그 종류 이름, 아니면 null. 대화 카드 · 모두 보기가 그 줄 위에 작은 한 줄로 그린다.
 * 한 종류의 줄은 붙어 있다(lib/providers/rank.ts rankRows — scripts/rule-price-kind-order.test.ts). 2026-12-11 점검 21차 13 · 규칙 시험: scripts/rule-price-kind-label.test.ts
 */
export const kindHeadAt = (items: readonly Pick<TalkCompareItem, "kind">[], index: number): string | null => {
  const kind = items[index]?.kind;
  return kind && (index === 0 || items[index - 1]?.kind !== kind) ? kind : null;
};
/** 상품 이름 앞 번호(참고 앱 캡처 16-3 의 1️⃣ 2️⃣ 3️⃣) */
export const COMPARE_KEYCAPS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"] as const;

// 줄바꿈(\s 는 줄 구분 문자까지 포함)을 띄어쓰기 하나로 — 받은 글이 새 줄 · 칸을 만들지 못한다
const flat = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
/*
 * 긴 글 줄이기 — 마디 끝(쉼표 · 가운뎃점 · 빗금 · 쌍반점 앞, 닫는 괄호 뒤, 여는 괄호 앞)에서만 자르고, 남은 여는 괄호는 닫는다. 나눔 글자로 끝나지 않는다.
 * 2026-12-10 손님 대화 점검 6차 19: 가격 글을 40자에서 잘라 "최저 5,000원부터 (기본형 5~15만 원, 표준형 15~50만 원," 처럼 끊겼다. 규칙 시험: scripts/rule-price-text-clause.test.ts
 */
const OPENERS: Record<string, string> = { "(": ")", "[": "]", "（": "）" };
const CLOSERS = new Set(Object.values(OPENERS));
const SEPARATORS = new Set([",", "，", "·", "・", ";", "/", "|"]);
const TRAILING = /[\s,，·・;:/|\-–—(（[]+$/;
const closeOpen = (text: string): string => {
  const stack: string[] = [];
  for (const ch of text) { if (OPENERS[ch]) stack.push(OPENERS[ch]); else if (CLOSERS.has(ch) && stack.at(-1) === ch) stack.pop(); }
  return text + stack.reverse().join("");
};
export function clipClause(value: string, max: number): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const ends: number[] = [];
  for (let i = 1; i < text.length; i++) {
    const ch = text[i]!, before = text[i - 1]!;
    if (SEPARATORS.has(ch) || OPENERS[ch]) ends.push(i);
    if (CLOSERS.has(before)) ends.push(i);
  }
  for (const end of [...new Set(ends)].sort((a, b) => b - a)) {
    if (end > max) continue;
    const head = text.slice(0, end).replace(TRAILING, "");
    if (!head) continue;
    const closed = closeOpen(head);
    if (closed.length <= max) return closed;
  }
  // 마디 끝이 없으면 띄어쓰기에서 — 열린 괄호부터는 뺀다
  const cut = text.slice(0, max).replace(/\s+\S*$/, "").replace(TRAILING, "");
  const open = Math.max(...Object.keys(OPENERS).map((ch) => cut.lastIndexOf(ch)));
  const plain = (open >= 0 && closeOpen(cut) !== cut ? cut.slice(0, open) : cut).replace(TRAILING, "");
  return plain || text.slice(0, max);
}
const httpsUrl = (value: unknown) => {
  if (typeof value !== "string" || value.length > COMPARE_LIMITS.url) return "";
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : ""; } catch { return ""; }
};
const EMOJI = /^\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*$/u;
const list = (value: unknown) => (Array.isArray(value) ? value : []);

export function cleanCompare(input: unknown): TalkCompare | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const title = flat(raw.title, COMPARE_LIMITS.title);
  if (!title) return null;
  const columns = list(raw.columns);
  const rows = list(raw.rows).flatMap((item): TalkCompareRow[] => { const row = (item ?? {}) as Record<string, unknown>; const name = typeof row.name === "string" ? flat(plainRowLatin(row.name), COMPARE_LIMITS.name) : "", value = typeof row.value === "string" ? clipClause(plainRowLatin(row.value), COMPARE_LIMITS.value) : ""; return name && value ? [{ name, value }] : []; }).slice(0, COMPARE_LIMITS.rows);
  const items = list(raw.items).flatMap((item): TalkCompareItem[] => {
    const one = (item ?? {}) as Record<string, unknown>;
    const name = typeof one.name === "string" ? flat(plainRowLatin(one.name), COMPARE_LIMITS.name) : "", url = httpsUrl(one.url), image = httpsUrl(one.image), source = flat(one.source, COMPARE_LIMITS.source);
    const reviews = typeof one.reviews === "number" && Number.isInteger(one.reviews) && one.reviews >= 0 && one.reviews <= COMPARE_LIMITS.reviews ? one.reviews : undefined;
    const pick = flat(one.pick, COMPARE_LIMITS.pick), kind = flat(one.kind, COMPARE_LIMITS.kind);
    // 지점 줄 — 이름 · https 주소가 다 있는 것만, 둘 이상일 때만(한 지점이면 그냥 줄)
    const branches = list(one.branches).flatMap((branch): TalkCompareBranch[] => { const b = (branch ?? {}) as Record<string, unknown>; const bName = typeof b.name === "string" ? flat(plainRowLatin(b.name), COMPARE_LIMITS.name) : "", bUrl = httpsUrl(b.url); return bName && bUrl ? [{ name: bName, url: bUrl }] : []; }).slice(0, COMPARE_LIMITS.items);
    return name && url ? [{ name, sub: typeof one.sub === "string" ? clipClause(plainRowLatin(one.sub), COMPARE_LIMITS.sub) : "", url, ...(image ? { image } : {}), ...(source ? { source } : {}), ...(reviews !== undefined ? { reviews } : {}), ...(pick ? { pick } : {}), ...(kind ? { kind } : {}), ...(branches.length >= 2 ? { branches } : {}) }] : [];
  }).slice(0, COMPARE_LIMITS.items)
    // 픽은 첫 줄 하나뿐(순서를 정한 문이 첫 줄에만 붙인다 — 다른 줄에 온 픽은 버린다)
    .map((item, index) => (index > 0 && item.pick ? (({ pick: _pick, ...rest }) => rest)(item) : item));
  if (!rows.length && !items.length) return null;
  const emoji = typeof raw.emoji === "string" && raw.emoji.length <= 16 && EMOJI.test(raw.emoji) ? raw.emoji : undefined;
  const after = flat(raw.after, COMPARE_LIMITS.after);
  return { ...(emoji ? { emoji } : {}), title, line: plainCardLine(flat(raw.line, COMPARE_LIMITS.line)),
    columns: columns.length === 2 ? [flat(columns[0], COMPARE_LIMITS.column), flat(columns[1], COMPARE_LIMITS.column)] : ["", ""], rows, items, ...(after ? { after } : {}) };
}

/**
 * 맡긴 일(작업 서버)의 비교 카드 줄도 같은 한 문(lib/providers/rank.ts rankRows)으로 — 저렴한 순 · 픽 조건이 맞으면 첫 줄이 픽.
 * 작업 서버가 보낸 후기 수 · 픽은 믿지 않는다(출처 페이지에서 코드가 확인한 수가 아니다) — 버리고 값만으로 다시 정한다. 표 줄(rows)은 그대로.
 */
export function rankedCompare(compare: TalkCompare): TalkCompare {
  // 한 카드는 한 부가세 기준(oneVatBasis — 16차 13): '별도' 줄은 보이는 글(sub)도 부가세를 더한 값으로
  // 지점 합친 줄도 작업 서버 말은 믿지 않는다(합치기는 가격 비교 카드의 한 문 brandRows 만 — 30차 10)
  const ranked = rankRows(oneVatBasis(compare.items.map(({ pick: _pick, reviews: _reviews, branches: _branches, ...item }) => ({ ...item, price: item.sub }))));
  return { ...compare, items: ranked.rows.map(({ price, ...rest }, index) => { const { vat: _vat, ...item } = rest as typeof rest & { vat?: unknown }; return { ...item, sub: clipClause(price, COMPARE_LIMITS.sub), ...(index === 0 && ranked.pick ? { pick: ranked.pick.text } : {}) }; }) };
}

/** 이 카드는 같은 AI 차례의 말보다 먼저 놓는다 — 참고 앱은 비교 카드 다음 말풍선이 요약 · 제안(명세 16 §2 · 캡처 16-3) */
export const cardBeforeWords = (card: TalkCard) => card.kind === "compare";

/** 대화 카드로 — 제목 · 한 줄은 다른 카드와 같은 칸(접힌 한 줄 · 서버 기록용), 내용은 compare */
export function compareCard(input: unknown, id: string): Extract<TalkCard, { kind: "compare" }> | null {
  const compare = cleanCompare(input);
  return compare ? { kind: "compare", id, title: compare.title, line: compare.line, compare } : null;
}
