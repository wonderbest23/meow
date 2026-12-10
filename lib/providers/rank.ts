import pickRaw from "../../data/providers/trusted-pick.json";
import { withIeyo } from "../josa";
import type { RowCount } from "./services";

/*
 * 믿을 수 있는 픽 — 손님에게 보이는 모든 업체 · 선택지 목록의 순서와 '고른 한 줄'을 정하는 한 문(가격 비교 카드 · 맡긴 일의 비교 카드 줄 모두 여기를 지난다).
 * 2026-12-10 사장님: "항상 모든건 저렴한거위주로, 리뷰가많거나 그런순으로 추천해줘야해 믿을수있는픽 같은개념으로 어떤 항목이든 사용자가 헷갈리지않게"
 *   순서   견줄 수 있는 줄(같은 기준의 원 값) → 원 값 낮은 순 → 값이 같으면 후기 많은 순 → 받은 순. 견줄 수 없는 줄(다른 단위 · 다른 종류 · 범위 · 한 사이트의 안내 시세 · 원 값 없음)은 그 뒤.
 *   기준   줄의 종류(표 sources.label) + 기간(월 · 1년 · 건당) — 기간은 표의 단위(sources.unit)에서, 표 단위가 없는 줄(웹 검색 줄)은 가격 글 맨 앞의 기간 말에서, 둘 다 없으면 서비스 단위에서.
 *          줄이 가장 많은 기준이 '견줄 수 있는 줄'이다(같으면 서비스 단위의 기간, 그다음 먼저 나온 기준).
 *   픽     첫 줄이 (가) 견줄 수 있는 줄이 둘 이상이고 서로 다른 업체가 둘 이상이거나, 견줄 수 있는 줄 가운데 후기 수가 있는 줄이 둘 이상이고
 *          (나) 값이 가장 낮거나, 가장 낮은 값이 같은 줄 가운데 후기가 가장 많을 때만. 아니면 픽 없음(한 사이트의 시세 줄 · 한 곳뿐 · 값도 후기도 같음).
 *   후기   출처 페이지가 스스로 올린 수만(읽는 법이 페이지에서 읽은 수 · 웹 검색 줄은 그 결과 글에 그 수가 '후기 N'으로 적혀 있을 때만 — reviewsOnPage). 짓거나 어림하지 않는다.
 *   부가세 견줄 때만 표의 vat 로 맞춘다 — '부가세 별도' 줄은 ×1.1(원 반올림), '부가세 포함'은 그대로, 둘 다 없으면 그대로 두되 '모름'. 보이는 가격 글은 그대로.
 *          픽 줄이 '별도'면 이유 · 말풍선이 '부가세를 더해도 …'라고 말한다. 맨 위 두 줄 값 차이가 10% 보다 작고 한쪽만 '모름'이면 픽 없음(순서는 그대로).
 *   이유   값과 후기 수라는 사실만(data/providers/trusted-pick.json) — '좋다 · 1위' 같은 말은 없다. 세무사도 같은 기준(사장님 결정) — 금액 주의 줄은 그대로 남는다.
 * 규칙 시험: scripts/rule-trusted-pick.test.ts
 */
export const PICK_TEXT = pickRaw as {
  badge: string;
  reason: { cheapest: string; cheapestReviews: string; tieReviews: string; cheapestVat: string; cheapestReviewsVat: string; tieReviewsVat: string };
  reviews: string;
  order: { price: string; priceReviews: string };
  say: { cheapest: string; tie: string; mostReviews: string; cheapestVat: string; tieVat: string };
  vat: { rate: number; uncertainGap: number; excluded: string[]; included: string[] };
  banned: string[];
};
const fill = (template: string, values: Record<string, string | number>) => template.replace(/\{(\w+)\}/g, (_, key: string) => {
  const value = values[key];
  return typeof value === "number" ? value.toLocaleString("en-US") : value ?? "";
});
/** 줄에 보이는 '후기 N개' */
export const reviewsText = (n: number) => fill(PICK_TEXT.reviews, { n });

const UNIT: Record<string, number> = { 억: 1e8, 만: 1e4, 천: 1e3, 백: 100 };
/** 가격 글의 첫 원 단위 값(5만 5천 원 · 55,000원 · 1억 2000만 원) — 원 값이 아니면 null */
export function parseWon(text: string): number | null {
  const match = text.match(/\d[\d,]*(?:\.\d+)?\s*(?:억|만|천|백)?(?:\s*\d[\d,]*(?:\.\d+)?\s*(?:만|천|백)?)*\s*원/);
  if (!match) return null;
  let total = 0;
  for (const part of match[0].matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(억|만|천|백)?/g)) total += Number(part[1].replace(/,/g, "")) * (part[2] ? UNIT[part[2]] : 1);
  return Number.isFinite(total) && total > 0 ? total : null;
}

/** 기간 말 — 단위 글 · 가격 글 맨 앞에서만 읽는다('월 기장료' · '1년 이용료' · '월 55,000원' · '건당 50,000원'). 기간이 없으면 빈 글 */
export function periodOf(text: string): string {
  const head = text.trim().match(/^(매월|월|1년|연|12개월|건당|1회|1건)(?=\s|\d|$)/)?.[1];
  if (!head) return "";
  return head === "월" || head === "매월" ? "월" : head === "건당" || head === "1회" || head === "1건" ? "건" : "년";
}
/** 범위 · 안내 시세 꼴의 가격 글 — '5만~10만 원' · '최저 … 최고' (견줄 수 없다) */
const RANGE = /\d\s*(?:원|만|천|억)?\s*[~∼〜]\s*\d|최저[\s\S]*최고/;

export type RankRow = { name: string; price: string; url: string; kind?: string; count?: RowCount; /** 표 sources.unit(읽은 줄만) */ unit?: string; /** 출처 페이지가 올린 후기 수 */ reviews?: number };
export type PickReason = { text: string; tie: boolean; reviews?: number; /** 픽 줄의 가격이 부가세 별도 — 더해서 견줬다 */ vat?: boolean };
export type VatBasis = "excluded" | "included" | "unknown";
const squashVat = (text: string) => text.toLowerCase().replace(/\s+/g, "");
/** 가격 글의 부가세 기준 — 표의 표시 말(vat.excluded · included)로만. '공과금 별도'는 부가세 표시가 아니다 */
export function vatBasis(price: string): VatBasis {
  const text = squashVat(price);
  if (PICK_TEXT.vat.excluded.some((word) => text.includes(squashVat(word)))) return "excluded";
  if (PICK_TEXT.vat.included.some((word) => text.includes(squashVat(word)))) return "included";
  return "unknown";
}
/** 견줄 값 — 부가세 별도면 ×rate(원 반올림), 아니면 가격 글의 원 값 그대로 */
export function comparedWon(price: string): number | null {
  const won = parseWon(price);
  return won === null ? null : vatBasis(price) === "excluded" ? Math.round(won * PICK_TEXT.vat.rate) : won;
}
export type Ranked<T> = { rows: T[]; /** 견줄 수 있는 줄인가(rows 와 같은 순서) */ comparable: boolean[]; /** 첫 줄이 픽이면 그 이유 */ pick: PickReason | null; /** 견줄 수 있는 줄이 둘 이상 — 카드가 '저렴한 순'이라 말할 수 있다 */ ordered: boolean; /** 후기 수가 있는 줄이 있다 */ anyReviews: boolean };

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
/** 서로 다른 업체 열쇠 — places 줄은 업체 · 지점마다, 그 밖에는 사이트마다 한 곳(lib/providers/tools.ts placeTally 와 같은 셈) */
const providerKey = (row: RankRow) => (row.count === "places" ? `${hostOf(row.url)}|${row.name}` : hostOf(row.url) || row.url);
const reviewsOf = (row: RankRow) => (typeof row.reviews === "number" && Number.isInteger(row.reviews) && row.reviews >= 0 ? row.reviews : undefined);

/** 줄의 견줄 기준 — 견줄 수 없으면 null */
export function priceBasis(row: RankRow, serviceUnit = ""): string | null {
  if (row.count === "guide" || parseWon(row.price) === null || RANGE.test(row.price)) return null;
  const period = periodOf(row.unit ?? "") || (row.unit ? "" : periodOf(row.price)) || periodOf(serviceUnit);
  return `${row.kind ?? ""}|${period}`;
}

/**
 * 한 문 — 줄 순서 + 픽. serviceUnit: 서비스 표의 unit(웹 검색 줄의 기간을 모를 때 · 기준이 같은 수일 때 고르는 데 쓴다)
 */
export function rankRows<T extends RankRow>(input: readonly T[], serviceUnit = ""): Ranked<T> {
  const items = input.map((row, index) => ({ row, index, value: comparedWon(row.price), vat: vatBasis(row.price), basis: priceBasis(row, serviceUnit), reviews: reviewsOf(row) }));
  const counts = new Map<string, number>();
  for (const item of items) if (item.basis !== null) counts.set(item.basis, (counts.get(item.basis) ?? 0) + 1);
  const servicePeriod = periodOf(serviceUnit);
  let main: string | null = null;
  for (const [basis, count] of counts) {
    const best = main === null ? 0 : counts.get(main)!;
    if (count > best || (count === best && main !== null && basis.split("|")[1] === servicePeriod && main.split("|")[1] !== servicePeriod)) main = basis;
  }
  const inMain = (item: (typeof items)[number]) => main !== null && item.basis === main;
  const byPrice = (a: (typeof items)[number], b: (typeof items)[number]) => (a.value ?? Infinity) - (b.value ?? Infinity) || (b.reviews ?? -1) - (a.reviews ?? -1) || a.index - b.index;
  const head = items.filter(inMain).sort(byPrice), tail = items.filter((item) => !inMain(item)).sort(byPrice);
  const ordered = [...head, ...tail];
  const anyReviews = items.some((item) => item.reviews !== undefined);
  let pick: PickReason | null = null;
  const first = head[0];
  if (first && first.value !== null) {
    const providers = new Set(head.map((item) => providerKey(item.row))).size;
    const reviewed = head.filter((item) => item.reviews !== undefined).length;
    const enough = (head.length >= 2 && providers >= 2) || reviewed >= 2;
    const tied = head.filter((item) => item.value === first.value);
    // 부가세 기준을 모르는 줄이 맨 위 두 줄의 순서를 정할 수 있으면(값 차이 10% 미만 · 한쪽만 모름) 고르지 않는다
    const second = head[1];
    const unsure = second?.value != null && (second.value - first.value) / first.value < PICK_TEXT.vat.uncertainGap && (first.vat === "unknown") !== (second.vat === "unknown");
    const vat = first.vat === "excluded";
    const reason = (plain: string, withVat: string) => (vat ? withVat : plain);
    if (enough && !unsure && tied.length === 1) {
      pick = first.reviews !== undefined ? { text: fill(reason(PICK_TEXT.reason.cheapestReviews, PICK_TEXT.reason.cheapestReviewsVat), { n: first.reviews }), tie: false, reviews: first.reviews, ...(vat ? { vat } : {}) } : { text: reason(PICK_TEXT.reason.cheapest, PICK_TEXT.reason.cheapestVat), tie: false, ...(vat ? { vat } : {}) };
    } else if (enough && !unsure && first.reviews !== undefined && tied.slice(1).every((item) => (item.reviews ?? -1) < first.reviews!)) {
      pick = { text: fill(reason(PICK_TEXT.reason.tieReviews, PICK_TEXT.reason.tieReviewsVat), { n: first.reviews }), tie: true, reviews: first.reviews, ...(vat ? { vat } : {}) };
    }
  }
  return { rows: ordered.map((item) => item.row), comparable: ordered.map(inMain), pick, ordered: head.length >= 2, anyReviews };
}

/** 카드 설명 줄의 순서 말 — 견줄 수 있는 줄이 둘 이상일 때만(후기 수가 있으면 값이 같을 때의 기준까지) */
export function orderText(ranked: Pick<Ranked<unknown>, "ordered" | "anyReviews">): string {
  return ranked.ordered ? (ranked.anyReviews ? PICK_TEXT.order.priceReviews : PICK_TEXT.order.price) : "";
}

/** 카드 다음 말풍선의 한 문장 — 픽이 있을 때만. 후기 문장은 그 줄이 후기 수가 있는 줄(둘 이상) 가운데 가장 많을 때만 */
export function pickSentence<T extends RankRow>(ranked: Ranked<T>): string {
  const first = ranked.rows[0];
  if (!ranked.pick || !first) return "";
  const vat = Boolean(ranked.pick.vat);
  if (ranked.pick.tie) return `${withIeyo(fill(vat ? PICK_TEXT.say.tieVat : PICK_TEXT.say.tie, { price: first.price, name: first.name }))}.`;
  const lead = `${withIeyo(fill(vat ? PICK_TEXT.say.cheapestVat : PICK_TEXT.say.cheapest, { price: first.price, name: first.name }))}.`;
  const mine = reviewsOf(first), others = ranked.rows.slice(1).map(reviewsOf).filter((n): n is number => n !== undefined);
  const most = mine !== undefined && others.length >= 1 && others.every((n) => n < mine);
  return most ? `${lead} ${fill(PICK_TEXT.say.mostReviews, { n: mine })}` : lead;
}

/*
 * 웹 검색 줄의 후기 수 — 그 줄 주소의 검색 결과 글(제목 · 요약)에 '후기 373건' · '리뷰 1,204개' · '373개의 후기'로 적힌 수일 때만 받는다(checkPriceRows 의 주소 확인과 같은 꼴).
 * AI 가 넘긴 수가 그 글에 없으면 버린다 — 후기 수를 짓지 못한다.
 */
export function reviewsOnPage(text: string): number[] {
  const out: number[] = [];
  for (const match of text.matchAll(/(?:후기|리뷰|이용\s*후기)\s*[:：]?\s*([\d,]+)\s*(?:건|개)?/g)) out.push(Number(match[1].replace(/,/g, "")));
  for (const match of text.matchAll(/([\d,]+)\s*(?:건|개)의?\s*(?:이용\s*)?(?:후기|리뷰)/g)) out.push(Number(match[1].replace(/,/g, "")));
  return out.filter((n) => Number.isInteger(n) && n >= 0);
}
export function verifiedReviews(claimed: unknown, pageText: string): number | undefined {
  const n = typeof claimed === "number" ? claimed : typeof claimed === "string" && /^[\d,]+$/.test(claimed.trim()) ? Number(claimed.replace(/,/g, "")) : NaN;
  return Number.isInteger(n) && n >= 0 && reviewsOnPage(pageText).includes(n) ? n : undefined;
}
