import pickRaw from "../../data/providers/trusted-pick.json";
import { hasFinalConsonant, withIGa, withIeyo } from "../josa";
import type { RowCount } from "./services";

/*
 * 믿을 수 있는 픽 — 손님에게 보이는 모든 업체 · 선택지 목록의 순서와 '고른 한 줄'을 정하는 한 문(가격 비교 카드 · 맡긴 일의 비교 카드 줄 모두 여기를 지난다).
 * 2026-12-10 사장님: "항상 모든건 저렴한거위주로, 리뷰가많거나 그런순으로 추천해줘야해 믿을수있는픽 같은개념으로 어떤 항목이든 사용자가 헷갈리지않게"
 *   순서   견줄 수 있는 줄(같은 기준의 원 값) → 원 값 낮은 순 → 값이 같으면 후기 많은 순 → 받은 순. 견줄 수 없는 줄(다른 단위 · 다른 종류 · 범위 · 한 사이트의 안내 시세 · 원 값 없음)은 그 뒤.
 *   기준   줄의 종류(표 sources.label) + 기간(월 · 1년 · 건당) — 기간은 표의 단위(sources.unit)에서, 표 단위가 없는 줄(웹 검색 줄)은 가격 글 맨 앞의 기간 말(맨 앞 이름표 뒤 포함 — pricePeriod)에서, 둘 다 없으면 서비스 단위에서.
 *          줄이 가장 많은 기준이 '견줄 수 있는 줄'이다(같으면 서비스 단위의 기간, 그다음 먼저 나온 기준).
 *   픽     첫 줄이 (가) 견줄 수 있는 줄이 둘 이상이고 서로 다른 업체가 둘 이상이거나, 견줄 수 있는 줄 가운데 후기 수가 있는 줄이 둘 이상이고
 *          (나) 값이 가장 낮거나, 가장 낮은 값이 같은 줄 가운데 후기가 가장 많을 때만. 아니면 픽 없음(한 사이트의 시세 줄 · 한 곳뿐 · 값도 후기도 같음).
 *   후기   출처 페이지가 스스로 올린 수만(읽는 법이 페이지에서 읽은 수 · 웹 검색 줄은 그 결과 글에 그 수가 '후기 N'으로 적혀 있을 때만 — reviewsOnPage). 짓거나 어림하지 않는다.
 *   부가세 견줄 때만 표의 vat 로 맞춘다 — '부가세 별도' 줄은 ×1.1(원 반올림), '부가세 포함'은 그대로, 둘 다 없으면 그대로 두되 '모름'. 보이는 가격 글의 숫자는 그대로,
 *          출처 표로 안 기준은 글에 넣는다(shownBasisPrice — 14차 14: 손님이 보는 두 줄의 기준이 달라 보였다).
 *          한 카드에 '포함' 줄과 '별도' 줄이 함께 보이면 '별도' 줄은 부가세를 더한 값으로 보여 준다(oneVatBasis — 16차 13). 기준을 모르는 줄은 아는 줄 뒤에 선다.
 *          픽 줄이 '별도'면 이유 · 말풍선이 '부가세를 더해도 …'라고 말한다. 모르는 줄이 맨 위 아는 줄보다 낮거나 차이가 10% 보다 작으면 픽 없음(unsure).
 *   이유   값과 후기 수라는 사실만(data/providers/trusted-pick.json) — '좋다 · 1위' 같은 말은 없다. 세무사도 같은 기준(사장님 결정) — 금액 주의 줄은 그대로 남는다.
 *   길잡이 2026-12-10 사장님 '어떤 항목이든 사용자가 헷갈리지않게' · 점검 11차 8 · 10 · 12 · 14 — 견줄 줄이 둘 이상인 카드(위 (가))는 늘 셋 가운데 하나(verdict):
 *          pick(알약 + 이유 + 픽 문장) · tie(가장 낮은 값을 여러 곳이 같이 가짐 — 한 문장) · unsure(기준을 아는 맨 위 줄과 모르는 줄을 정할 수 없음 — 한 문장). 글은 표의 guide.
 *          값이 같으면 물은 곳(줄 이름에 손님이 말한 동네 — nearLine 과 같은 신호 nameInArea) → 후기가 다른 같은 값 줄보다 많은 줄 하나(1개 대 0개도 — 이유는 그 수 그대로)
 *          → 모두 한 업체의 지점(같은 사이트 · 줄 이름이 출처 표 이름으로 시작 — options.brand)이면 그 업체(카드는 지점 줄들을 업체 한 줄로 합쳐 알약 — brandRows · 30차 10,
 *            문장은 업체 이름 + 지점 수 + 고르는 법) → tie.
 *          tie 는 서로 다른 업체이고 값도 후기도 같을 때만(2026-12-11 점검 25차 8 · 10 — 규칙 시험 scripts/rule-tie-pick-resolves.test.ts)
 *          부가세 기준은 가격 글의 표시 → 없으면 줄의 vat(출처 표 services.json sources[].vat — 그 페이지가 스스로 적은 것만)
 *          견줄 수 없어도 카드에 값 줄이 둘 이상이면(2026-12-10 점검 13차 13: 주식회사 줄 하나 + 다른 상품 줄 셋 — 아무 말도 없었다) single(그 기준의 줄 하나 · 함께 보이는 다른 종류)
 *          또는 one(견줄 줄이 모두 한 곳의 값 — 가장 낮은 값). 알약은 없다
 *   종류   줄이 서로 다른 종류(서비스 표 kinds · products — options.order 가 표의 순서)에 속하면 종류가 먼저(2026-12-11 점검 20차 16: 카드 단말기 · 키오스크 줄이 값 순서로만 섰다):
 *          견준 종류(물은 · 기본 종류, 없으면 견줄 줄이 가장 많은 종류 — 같으면 표 순서)가 맨 위, 나머지는 한 종류씩 붙여서(그 종류의 가장 낮은 값 순서 — 종류마다 줄이 하나면 예전 값 순서 그대로), 종류 안은 저렴한 순. 표에 없는 종류 · 종류를 모르는 줄은 한 무리로 같은 셈
 * 규칙 시험: scripts/rule-trusted-pick.test.ts · scripts/rule-pick-always-guides.test.ts · scripts/rule-price-kind-order.test.ts
 */
export const PICK_TEXT = pickRaw as {
  badge: string;
  branchRow: string;
  reason: { cheapest: string; cheapestReviews: string; tieReviews: string; tieReviewed: string; brand: string; cheapestVat: string; cheapestReviewsVat: string; tieReviewsVat: string; tieReviewedVat: string; brandVat: string; tieArea: string; tieAreaVat: string };
  reviews: string;
  order: { price: string };
  say: { cheapest: string; tie: string; mostReviews: string; cheapestVat: string; tieVat: string; tieReviewed: string; tieReviewedVat: string; tieArea: string; tieAreaVat: string };
  minReviews: number;
  guide: { tie: string; national: string; fewReviews: string; unsureFirst: string; unsureSecond: string; included: string; excluded: string; vatAdded: string; single: string; singleBasis: string; singleOthers: string; singleOthersBasis: string; goingRate: string; one: string; oneBrief: string; branches: string; value: string };
  kind: { in: string; inTie: string };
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
/**
 * 가격 글의 기간 — 첫 값 바로 앞의 기간 말('비상주 월 30,000원' · '(1인실) 월 450,000원' · '부가세 별도: 월 …' · '최소 1년 약정 월 45,000원'의 '월'). 없으면 맨 앞 기간 말('1년 이용료 300,000원').
 *   값 앞 조건 말 속 기간 말('최소 1년 약정' · '보증금 없이 1년 계약' · '12개월 약정 시')은 값의 기간이 아니다.
 * 2026-12-20 PR #961 독립 대조 2차: 섞인 줄에서 떼어 낸 몫은 따로 적은 몫과 같은 글자여야 해(lib/providers/tools.ts askedKindPrice) 표시 말을 옮기지 않는다 — 기간은 여기서 표시 말 뒤에서도 읽는다.
 * 3차 깨 보기 둘째: 이름표 뒤 첫 기간 말을 읽어 '최소 1년 약정 월 45,000원'이 연 값으로 '비상주 연 300,000원'과 견주어져 '가장 저렴해요'를 받았다(scripts/rule-price-kind-values.test.ts 8)
 */
const FIRST_WON = /\d[\d,]*(?:\.\d+)?\s*(?:억|만|천|백)?(?:\s*\d[\d,]*(?:\.\d+)?\s*(?:만|천|백)?)*\s*원/;
const PERIOD_BEFORE_VALUE = /(?:^|[\s(:：])(매월|월|1년|연|12개월|건당|1회|1건)\s*$/;
export const pricePeriod = (price: string): string => {
  const at = price.search(FIRST_WON);
  const direct = at >= 0 ? PERIOD_BEFORE_VALUE.exec(price.slice(0, at))?.[1] : undefined;
  return direct ? periodOf(direct) : periodOf(price);
};
/** 범위 · 안내 시세 꼴의 가격 글 — '5만~10만 원' · '최저 … 최고' (견줄 수 없다) */
const RANGE = /\d\s*(?:원|만|천|억)?\s*[~∼〜]\s*\d|최저[\s\S]*최고/;

export type VatBasis = "excluded" | "included" | "unknown";
export type RankRow = { name: string; price: string; url: string; kind?: string; count?: RowCount; /** 표 sources.unit(읽은 줄만) */ unit?: string; /** 출처 페이지가 올린 후기 수 */ reviews?: number;
  /** 출처 페이지가 스스로 적은 부가세 기준(services.json sources[].vat) — 가격 글에 표시가 없을 때만 쓴다 */ vat?: Exclude<VatBasis, "unknown"> };
export type PickReason = { text: string; tie: boolean; reviews?: number; /** 같은 값 줄 가운데 후기가 있는 줄이 이 줄 하나(다른 줄은 0 · 모름) — '후기가 있는 곳' */ only?: boolean;
  /** 같은 값 줄이 모두 한 업체의 지점 — 그 업체가 픽(이름 · 지점 수) */ brand?: { name: string; count: number }; /** 픽 줄의 가격이 부가세 별도 — 더해서 견줬다 */ vat?: boolean; /** 같은 값 가운데 물은 곳에 있어 골랐다 */ area?: string; /** 다른 종류 줄이 섞인 카드에서 이 종류끼리만 견줬다(이유 · 문장이 종류를 앞에 말한다) */ kind?: string };
const squashVat = (text: string) => text.toLowerCase().replace(/\s+/g, "");
/** 가격 글의 부가세 기준 — 표의 표시 말(vat.excluded · included)로만. '공과금 별도'는 부가세 표시가 아니다 */
export function vatBasis(price: string): VatBasis {
  const text = squashVat(price);
  if (PICK_TEXT.vat.excluded.some((word) => text.includes(squashVat(word)))) return "excluded";
  if (PICK_TEXT.vat.included.some((word) => text.includes(squashVat(word)))) return "included";
  return "unknown";
}
/** 견줄 값 — 부가세 별도면 ×rate(원 반올림), 아니면 가격 글의 원 값 그대로 */
export function comparedWon(price: string, source?: RankRow["vat"]): number | null {
  const won = parseWon(price);
  return won === null ? null : rowVat(price, source) === "excluded" ? Math.round(won * PICK_TEXT.vat.rate) : won;
}
/** 줄의 부가세 기준 — 가격 글의 표시가 먼저, 없으면 출처 표의 기준 */
export function rowVat(price: string, source?: RankRow["vat"]): VatBasis {
  const own = vatBasis(price);
  return own !== "unknown" ? own : source ?? "unknown";
}
/**
 * 보이는 가격 글의 부가세 기준 — 글에 표시가 없고 출처 표(services.json sources[].vat — 그 페이지가 스스로 적은 것)가 기준을 알면 그 말을 글에 넣는다(숫자는 그대로).
 * 2026-12-10 점검 14차 14: '합계 90,000원(관납료 포함)'(상표맨 — 페이지는 부가세 포함이라 적음)에 픽, 둘째 줄은 '총 94,400원(관납료 · 부가세 포함)' — 손님 눈에는 기준이 다른 두 줄을 견준 픽이었다.
 *   첫 원 값 바로 뒤에 넣는다: 뒤 괄호가 '(… 포함)'이고 포함이면 '(관납료 · 부가세 포함)', 다른 괄호면 그 첫머리에 '부가세 포함, ', 괄호가 없으면 '(부가세 포함)' · '(부가세 별도)'.
 *   픽 · 문장은 늘 손님이 보는 기준끼리 견준다
 */
export function shownBasisPrice(price: string, source?: RankRow["vat"]): string {
  if (!source || vatBasis(price) !== "unknown" || parseWon(price) === null) return price;
  const word = source === "included" ? PICK_TEXT.guide.included : PICK_TEXT.guide.excluded;
  const head = headPrice(price), rest = price.slice(head.length);
  const group = rest.match(/^\s*\(([^()]*)\)/);
  if (!group) return `${head}(${word})${rest}`;
  const inner = group[1]!.trim(), after = rest.slice(group[0].length);
  const merged = source === "included" && /\S\s*포함$/.test(inner) ? `${inner.replace(/\s*포함$/, "")} · ${word}` : `${word}, ${inner}`;
  return `${head}(${merged})${after}`;
}
/*
 * 한 카드는 한 부가세 기준 — 2026-12-10 손님 대화 점검 16차 13: 한 목록에 '수수료 240,900원(부가세 포함, …)' · '건당 300,000원(부가세 별도)' · '수수료 383,900원(부가세 포함, …)' · '600,000원(부가세 별도)'이
 *   섞여 손님이 숫자를 그대로 견줬다. 카드에 '포함' 줄과 '별도' 줄이 함께 보이면 '별도' 줄은 코드가 부가세를 더한 값(×rate · 원 반올림)으로 보여 주고 페이지가 올린 값은 괄호에 남긴다(includedPrice).
 *   모두 '별도'이거나 모두 '포함'이면 그대로(이미 한 기준). 기준을 모르는 줄은 그대로 두고 순서에서 아는 줄 뒤에 선다(rankRows). 카드를 만드는 모든 길이 여기를 지난다(가격 비교 카드 · 맡긴 일의 비교 카드).
 * 규칙 시험: scripts/rule-pick-always-guides.test.ts 11 · 12
 */
const WON_TAIL = /\d[\d,]*(?:\.\d+)?\s*(?:억|만|천|백)?(?:\s*\d[\d,]*(?:\.\d+)?\s*(?:만|천|백)?)*\s*원$/;
/** '부가세 별도' 가격 글 → 부가세를 더한 값의 글('건당 300,000원(부가세 별도)' → '건당 330,000원(부가세 포함 · 부가세 전 300,000원)'). 별도가 아니면 그대로.
 * 괄호 말은 표 한 곳(guide.vatAdded) — 2026-12-11 점검 25차: '올린 값'을 손님이 알아듣지 못했다(scripts/rule-price-tail-plain.test.ts) */
export function includedPrice(price: string): string {
  if (vatBasis(price) !== "excluded") return price;
  const head = headPrice(price), number = head.match(WON_TAIL)?.[0], won = parseWon(head);
  if (!number || won === null) return price;
  const loose = (word: string) => word.replace(/\s+/g, "").split("").map((char) => char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*");
  const words = new RegExp(`\\s*(?:${PICK_TEXT.vat.excluded.map(loose).join("|")})\\s*`, "gi");
  // 값 앞의 별도 표시('부가세 별도: 비상주 월 …')도 지운다 — 더한 값 앞에 '별도'가 남으면 '부가세 별도: … 33,000원(부가세 포함 …)'처럼 서로 어긋난다(2026-12-20 PR #961 대조 2차)
  const before = head.slice(0, head.length - number.length), cleaned = before.replace(words, " ").replace(/[([]\s*[)\]]/g, " ").replace(/^\s*[:：,·/|]\s*/, "").replace(/\s+/g, " ").replace(/^\s+/, "");
  const added = `${cleaned}${Math.round(won * PICK_TEXT.vat.rate).toLocaleString("en-US")}원`;
  // 별도 표시를 지우고 빈 괄호 · 앞뒤에 남은 이음표를 정리한다
  const rest = price.slice(head.length).replace(words, " ").replace(/\(\s*[,·/]?\s*/g, "(").replace(/\s*[,·/]?\s*\)/g, ")").replace(/\(\s*\)/g, "").replace(/\s+/g, " ").replace(/\s+$/, "");
  // 페이지가 적은 부가세 전 값도 더한 값과 같은 숫자 꼴로('부가세 전 112,500원' — 한 가격 줄은 한 숫자 꼴 · 2026-12-10 점검 17차 19: '약 123,750원(부가세 포함 · 올린 값 11만 2,500원)')
  const note = fill(PICK_TEXT.guide.vatAdded, { price: `${won.toLocaleString("en-US")}원` });
  const lead = rest.match(/^[^()·]*/)![0].replace(/\s+$/, ""), after = rest.slice(rest.match(/^[^()·]*/)![0].length);
  const group = after.match(/^\(([^()]*)\)/);
  return group ? `${added}${lead}(${note}, ${group[1]!.trim()})${after.slice(group[0].length)}` : `${added}${lead}(${note})${after ? ` ${after.trim()}` : ""}`;
}
/** 카드 줄을 한 부가세 기준으로 — '포함' 줄과 '별도' 줄이 함께 있으면 '별도' 줄을 부가세를 더한 값으로(vat 도 included). 아니면 그대로 */
export function oneVatBasis<T extends { price: string; vat?: Exclude<VatBasis, "unknown"> }>(rows: readonly T[]): T[] {
  const bases = new Set(rows.map((row) => rowVat(row.price, row.vat)));
  if (!(bases.has("included") && bases.has("excluded"))) return [...rows];
  return rows.map((row) => (rowVat(row.price, row.vat) === "excluded" ? { ...row, price: includedPrice(rowVat(row.price) === "excluded" ? row.price : shownBasisPrice(row.price, "excluded")), vat: "included" as const } : row));
}
/** 가격 글의 첫 원 값까지('1년 240,000원(월 20,000원꼴) · …' → '1년 240,000원') — 길잡이 문장에 쓴다. 원 값이 없으면 글 그대로 */
export function headPrice(price: string): string {
  const match = price.match(/^[\s\S]*?\d[\d,]*(?:\.\d+)?\s*(?:억|만|천|백)?(?:\s*\d[\d,]*(?:\.\d+)?\s*(?:만|천|백)?)*\s*원/);
  return (match ? match[0] : price).trim();
}
/*
 * 손님이 말한 곳(동네) — '서울 성수동'처럼 여러 낱말이면 맨 끝 낱말, 2자 넘으면 끝의 시 · 군 · 구 · 동 · 역을 뗀 줄기. 줄 이름에 그 줄기가 있으면 그 곳의 줄이다.
 * 가까운 곳 한 문장(lib/providers/tools.ts nearLine)과 같은 신호 — 한 곳
 */
export const stemPlace = (word: string) => (word.length > 2 ? word.replace(/[시군구동역]$/, "") : word);
export const askedArea = (asked: string) => asked.trim().split(/\s+/).at(-1) ?? "";
export function nameInArea(name: string, asked: string): boolean {
  const area = askedArea(asked);
  if (!area) return false;
  const squash = (text: string) => text.replace(/\s+/g, "");
  return squash(name).includes(squash(stemPlace(area)));
}
/** 길잡이 — 견줄 줄이 둘 이상인 카드는 셋 가운데 하나(pick · tie · unsure), 아니면 none */
export type Verdict<T> =
  | { kind: "pick" }
  | { kind: "tie"; count: number; places: boolean; price: string; fewReviews: boolean }
  | { kind: "unsure"; first: T; second: T; firstVat: VatBasis; secondVat: VatBasis; /** 기준을 모르는 둘째 줄의 값이 첫 줄보다 낮다(아는 줄 뒤에 두었다) */ lower: boolean }
  /** 카드에 값 줄이 둘 이상인데 견줄 기준(물은 · 기본 종류 + 기간)의 줄이 하나뿐 — 그 줄 하나와 함께 보이는 다른 종류(others) */
  | { kind: "single"; row: T; others: string[] }
  /** 견줄 기준의 줄이 둘 이상인데 모두 한 곳(사이트)의 값 — 가장 낮은 줄과 줄 수 */
  | { kind: "one"; row: T; count: number }
  | { kind: "none" };
export type Ranked<T> = { rows: T[]; /** 견줄 수 있는 줄인가(rows 와 같은 순서) */ comparable: boolean[]; /** 첫 줄이 픽이면 그 이유 */ pick: PickReason | null; /** 견줄 수 있는 줄이 둘 이상 — 카드가 '저렴한 순'이라 말할 수 있다 */ ordered: boolean; /** 후기 수가 있는 줄이 있다 */ anyReviews: boolean;
  /** 길잡이(pick 이면 pick 과 같다) */ verdict: Verdict<T>;
  /** 다른 종류 줄이 섞여 견준 종류를 말해야 할 때 그 종류(아니면 빈 글) — 12차 D */ named: string;
  /** 견준 종류와 다른, 함께 보이는 값 줄의 종류(named 일 때만 — 17차 13: 왜 그대로 견줄 수 없는지 한 문장) */ apart?: string[] };

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
/** 서로 다른 업체 열쇠 — places 줄은 업체 · 지점마다, 그 밖에는 사이트마다 한 곳(lib/providers/tools.ts placeTally 와 같은 셈) */
const providerKey = (row: RankRow) => (row.count === "places" ? `${hostOf(row.url)}|${row.name}` : hostOf(row.url) || row.url);
const reviewsOf = (row: RankRow) => (typeof row.reviews === "number" && Number.isInteger(row.reviews) && row.reviews >= 0 ? row.reviews : undefined);

/** 줄의 견줄 기준 — 견줄 수 없으면 null */
export function priceBasis(row: RankRow, serviceUnit = ""): string | null {
  if (row.count === "guide" || parseWon(row.price) === null || RANGE.test(row.price)) return null;
  const period = periodOf(row.unit ?? "") || (row.unit ? "" : pricePeriod(row.price)) || periodOf(serviceUnit);
  return `${row.kind ?? ""}|${period}`;
}

/**
 * 한 문 — 줄 순서 + 픽. serviceUnit: 서비스 표의 unit(웹 검색 줄의 기간을 모를 때 · 기준이 같은 수일 때 고르는 데 쓴다)
 */
export function rankRows<T extends RankRow>(input: readonly T[], serviceUnit = "", options: { /** 손님이 말한 곳 — 값이 같을 때 그 곳의 줄을 먼저 */ area?: string; /** 견줄 종류(물은 종류 · 표의 기본 종류 — lib/providers/services.ts targetKind) — 그 종류 줄이 있으면 견줄 줄은 그 종류 안에서만 */ target?: string; /** 종류가 여럿인 서비스 — 다른 종류 줄이 섞이면 견준 종류를 말한다 */ name?: boolean; /** 서비스 표의 종류 순서(kinds · products) — 줄의 종류가 둘 이상이면 종류가 먼저(20차 16) */ order?: readonly string[];
  /** 줄이 속한 업체(지점을 여럿 둔 출처의 표 이름 — 줄 이름이 그 이름으로 시작할 때만 · lib/providers/tools.ts shownRanking). 빈 글이면 모름 — 25차 10 */ brand?: (row: T) => string } = {}): Ranked<T> {
  const area = options.area?.trim() ?? "";
  const items = input.map((row, index) => ({ row, index, value: comparedWon(row.price, row.vat), vat: rowVat(row.price, row.vat), basis: priceBasis(row, serviceUnit), reviews: reviewsOf(row), here: area ? nameInArea(row.name, area) : false }));
  const counts = new Map<string, number>();
  for (const item of items) if (item.basis !== null) counts.set(item.basis, (counts.get(item.basis) ?? 0) + 1);
  const servicePeriod = periodOf(serviceUnit);
  let main: string | null = null;
  // 견줄 종류가 정해졌고 그 종류 줄이 있으면 그 종류의 기준만 후보(다른 종류 줄이 더 싸거나 많아도 견주지 않는다 — 12차 D · 13: 등기 단독 · 유한회사 · 설립 + 주소를 주식회사 설립과 한 줄로 견줬다)
  const kindOfBasis = (basis: string) => basis.slice(0, basis.lastIndexOf("|"));
  const target = options.target ?? "";
  const scoped = target && [...counts.keys()].some((basis) => kindOfBasis(basis) === target);
  // 종류 순서(표) — 줄의 종류가 둘 이상일 때만 쓴다. 표에 없는 종류 · 종류를 모르는 줄은 맨 뒤
  const order = options.order ?? [];
  const kindAt = (kind: string | undefined) => { const at = order.indexOf(kind ?? ""); return at < 0 ? order.length : at; };
  const grouped = order.length > 1 && new Set(items.map((item) => item.row.kind).filter((kind) => kind && order.includes(kind))).size > 1;
  for (const [basis, count] of counts) {
    if (scoped && kindOfBasis(basis) !== target) continue;
    const best = main === null ? 0 : counts.get(main)!;
    const period = (one: string) => one.split("|")[1] === servicePeriod;
    // 줄 수가 같으면 서비스 단위의 기간 → (종류가 섞인 카드) 표에서 앞선 종류
    if (count > best || (count === best && main !== null && (period(basis) && !period(main) || (grouped && period(basis) === period(main) && kindAt(kindOfBasis(basis)) < kindAt(kindOfBasis(main)))))) main = basis;
  }
  type Item = (typeof items)[number];
  const inMain = (item: Item) => main !== null && item.basis === main;
  // 값 → 물은 곳 → 후기 많은 순 → 받은 순
  const byPrice = (a: Item, b: Item) => (a.value ?? Infinity) - (b.value ?? Infinity) || Number(b.here) - Number(a.here) || (b.reviews ?? -1) - (a.reviews ?? -1) || a.index - b.index;
  // 부가세 기준을 아는 줄과 모르는 줄이 함께 견줄 줄이면, 아는 줄(한 기준으로 맞춘 값)이 먼저 · 모르는 줄은 그 뒤(16차 13 — oneVatBasis)
  const known = (item: Item) => item.vat !== "unknown";
  const sorted = items.filter(inMain).sort(byPrice);
  const mixed = sorted.some(known) && sorted.some((item) => !known(item));
  // 견주지 않는 줄 — 종류가 섞였으면 견준 종류의 나머지 줄(다른 기간 · 범위)이 먼저(맨 위 무리에 붙는다), 그다음 표의 종류 순서로 한 종류씩, 종류 안은 값 순서(20차 16)
  const headKind = main === null ? "" : kindOfBasis(main);
  const rest = items.filter((item) => !inMain(item)).sort(byPrice);
  // 다른 종류는 그 종류의 가장 낮은 줄 순서로(종류마다 줄이 하나면 예전 값 순서 그대로) — 표에 없는 종류 · 종류를 모르는 줄(시세 줄 …)은 한 무리로 같은 셈
  const groupKey = (kind: string | undefined) => (kind && order.includes(kind) ? kind : "");
  const firstAt = new Map<string, number>();
  rest.forEach((item, at) => { const key = groupKey(item.row.kind); if (!firstAt.has(key)) firstAt.set(key, at); });
  const groupAt = (kind: string | undefined) => (headKind && kind === headKind ? -1 : firstAt.get(groupKey(kind)) ?? rest.length);
  const byKind = (a: Item, b: Item) => groupAt(a.row.kind) - groupAt(b.row.kind) || byPrice(a, b);
  const head = mixed ? [...sorted.filter(known), ...sorted.filter((item) => !known(item))] : sorted, tail = grouped ? [...rest].sort(byKind) : rest;
  const ordered = [...head, ...tail];
  const anyReviews = items.some((item) => item.reviews !== undefined);
  let pick: PickReason | null = null;
  let verdict: Verdict<T> = { kind: "none" };
  // 카드에 다른 종류 줄이 섞였으면 견준 종류를 이유 · 문장 앞에 말한다
  const mainKind = main === null ? "" : kindOfBasis(main);
  const named = options.name && mainKind && items.some((item) => (item.row.kind ?? "") !== mainKind) ? mainKind : "";
  const lead = (tie: boolean) => (named ? fill(tie ? PICK_TEXT.kind.inTie : PICK_TEXT.kind.in, { kind: named }) : "");
  const first = head[0];
  if (first && first.value !== null) {
    const providers = new Set(head.map((item) => providerKey(item.row))).size;
    const reviewed = head.filter((item) => item.reviews !== undefined).length;
    const enough = (head.length >= 2 && providers >= 2) || reviewed >= 2;
    const tied = head.filter((item) => item.value === first.value);
    // 기준을 모르는 줄(아는 줄 뒤에 선다)이 맨 위 아는 줄보다 낮거나 차이가 uncertainGap 안이면 고르지 않는다 — 그렇다는 한 문장(unsure).
    //   모르는 줄이 더 낮아 보이면(lower) '뒤에 두었다'고 말한다 — '가장 낮은 값'이 그 줄이 아님을 숨기지 않는다
    const second = mixed ? head.find((item) => !known(item)) : undefined;
    const unsure = second?.value != null && (second.value - first.value) / first.value < PICK_TEXT.vat.uncertainGap;
    const vat = first.vat === "excluded";
    const reason = (plain: string, withVat: string) => (vat ? withVat : plain);
    const extra = vat ? { vat } : {};
    if (enough && unsure) {
      verdict = { kind: "unsure", first: first.row, second: second!.row, firstVat: first.vat, secondVat: second!.vat, lower: second!.value! < first.value };
    } else if (enough && tied.length === 1) {
      pick = first.reviews !== undefined ? { text: fill(reason(PICK_TEXT.reason.cheapestReviews, PICK_TEXT.reason.cheapestReviewsVat), { n: first.reviews }), tie: false, reviews: first.reviews, ...extra } : { text: reason(PICK_TEXT.reason.cheapest, PICK_TEXT.reason.cheapestVat), tie: false, ...extra };
    } else if (enough) {
      // 같은 값 — 물은 곳의 줄이 하나면 그 줄, 여럿이면 그 가운데서 후기로(이긴 줄 후기가 minReviews 이상일 때만), 아니면 같음 문장
      const here = tied.filter((item) => item.here);
      const pool = here.length && here.length < tied.length ? here : tied;
      const top = pool[0]!;
      // 한 업체의 지점들 — 같은 사이트이고 줄 이름이 그 업체(출처 표 이름)로 시작하는 places 줄(찾아줘세무사 같은 모음 사이트의 다른 업체는 아니다)
      const brandOf = (item: Item) => (item.row.count === "places" && options.brand ? options.brand(item.row) : "");
      const brand = brandOf(first);
      if (pool !== tied && pool.length === 1) {
        pick = { text: fill(reason(PICK_TEXT.reason.tieArea, PICK_TEXT.reason.tieAreaVat), { area: askedArea(area) }), tie: true, area: askedArea(area), ...extra };
      } else if (top.reviews !== undefined && top.reviews >= 1 && pool.slice(1).every((item) => (item.reviews ?? -1) < top.reviews!)) {
        // 후기가 다른 같은 값 줄보다 많은 줄이 하나 — 1개 대 0개도 픽(25차 8). 다른 줄에 후기가 없으면 '후기가 있는 곳', 있으면 '가장 많아요' — 수는 그대로
        const only = pool.slice(1).every((item) => !(item.reviews !== undefined && item.reviews > 0));
        pick = { text: fill(only ? reason(PICK_TEXT.reason.tieReviewed, PICK_TEXT.reason.tieReviewedVat) : reason(PICK_TEXT.reason.tieReviews, PICK_TEXT.reason.tieReviewsVat), { n: top.reviews }), tie: true, reviews: top.reviews, ...(only ? { only } : {}), ...extra };
      } else if (brand && tied.every((item) => brandOf(item) === brand && hostOf(item.row.url) === hostOf(first.row.url))) {
        // 가장 낮은 값이 모두 한 업체의 지점 — 그 업체가 픽, 손님은 지점만 고른다(25차 10)
        pick = { text: reason(PICK_TEXT.reason.brand, PICK_TEXT.reason.brandVat), tie: false, brand: { name: brand, count: tied.length }, ...extra };
      } else {
        const places = new Set(tied.map((item) => providerKey(item.row))).size === tied.length;
        verdict = { kind: "tie", count: tied.length, places, price: headPrice(first.row.price), fewReviews: tied.every((item) => item.reviews !== undefined && item.reviews < PICK_TEXT.minReviews) };
      }
    }
    if (pick) { pick = { ...pick, text: `${lead(pick.tie)}${pick.text}`, ...(named ? { kind: named } : {}) }; verdict = { kind: "pick" }; }
    // 견줄 수 없어도 카드에 값 줄이 둘 이상이면 길잡이 하나는 늘 있다(2026-12-10 점검 13차 13: 주식회사 줄 하나 · 등기만 · 유한회사 · 설립 + 주소 줄 셋 — 알약도 문장도 없었다)
    if (!enough && items.filter((item) => item.basis !== null).length >= 2) {
      if (head.length === 1) {
        const others = [...new Set(tail.filter((item) => item.basis !== null).map((item) => item.row.kind ?? "").filter((kind) => kind && kind !== mainKind))];
        verdict = { kind: "single", row: first.row, others };
      } else verdict = { kind: "one", row: first.row, count: head.length };
    }
  }
  const apart = named ? [...new Set(items.filter((item) => item.basis !== null).map((item) => item.row.kind ?? "").filter((kind) => kind && kind !== mainKind))] : [];
  return { rows: ordered.map((item) => item.row), comparable: ordered.map(inMain), pick, ordered: head.length >= 2, anyReviews, verdict, named, apart };
}

/*
 * 한 업체의 지점이 픽이면 카드 줄도 그 업체 한 줄 — 2026-12-11 점검 30차 10('서울 성수동 비상주 사무실' → 서울 전체로 넓힘):
 *   맨 위 같은 값 세 줄이 코워크시티 세 지점이었고, 알약이 아무 지점(강남구청 — 성수동에서 먼 곳) 줄에 붙었는데 말풍선 · 신청서는 '코워크시티'를 말했다.
 *   픽이 업체(pick.brand — 물은 곳에 있는 지점이 없고, 후기로도 한 지점이 갈리지 않음)면 그 같은 값 지점 줄들(맨 위 count 줄 — rankRows 가 같은 값을 먼저 세운다)을
 *   업체 한 줄로 합친다: 이름은 표의 branchRow('코워크시티 · 지점 3곳'), 값은 같은 값 줄의 가격 글, 주소는 첫 지점의 출처 주소, 지점마다 이름 · 출처 주소(branches — 화면이 지점 줄로 그린다).
 *   알약 · 이유는 그 업체 줄에, 말풍선(pickSentence)과 신청서 사무실 칸(officeOfUrl — 첫 지점 주소의 업체)도 그 업체 — 셋이 같은 것을 말한다.
 *   물은 곳에 있는 지점이 픽이면(pick.area) 지금처럼 그 지점 줄. 찾은 수(곳 · 가지)는 합치기 전 줄로 센다(지점 하나가 한 곳).
 * 규칙 시험: scripts/rule-pick-names-one-thing.test.ts
 */
export type BranchLink = { name: string; url: string };
/** 줄 이름에서 업체 이름 뒤 — '코워크시티 서울 강남구청 직영점' → '서울 강남구청 직영점'(빈칸은 보지 않고 견준다). 남는 것이 없으면 줄 이름 그대로 */
export function branchName(name: string, brand: string): string {
  const want = brand.replace(/\s+/g, "");
  let seen = 0, at = 0;
  for (; at < name.length && seen < want.length; at++) if (!/\s/.test(name[at]!)) { if (name[at] !== want[seen]) return name; seen++; }
  const rest = name.slice(at).replace(/^[\s·\-–—,:]+/, "").trim();
  return seen === want.length && rest ? rest : name;
}
/** 픽이 한 업체의 지점들이면 그 줄들을 업체 한 줄(branches)로 — 아니면 줄 그대로 */
export function brandRows<T extends RankRow>(ranked: Pick<Ranked<T>, "rows" | "pick">): Array<T & { branches?: BranchLink[] }> {
  const brand = ranked.pick?.brand;
  if (!brand || brand.count < 2 || ranked.rows.length < brand.count) return [...ranked.rows];
  const tied = ranked.rows.slice(0, brand.count), first = tied[0]!;
  const { reviews: _reviews, ...rest } = first;
  const merged = { ...rest, name: fill(PICK_TEXT.branchRow, { name: brand.name, count: brand.count }), branches: tied.map((row) => ({ name: branchName(row.name, brand.name), url: row.url })) } as T & { branches: BranchLink[] };
  return [merged, ...ranked.rows.slice(brand.count)];
}

/**
 * 카드 설명 줄의 순서 말 — 견줄 수 있는 줄이 둘 이상일 때만 '저렴한 순'.
 * 값이 같을 때의 기준('값이 같으면 후기 많은 순')은 설명 줄에 두지 않는다 — 375 폭에서 설명 줄이 두 줄이 됐다(2026-12-11 사장님 '가독성이 떨어지잖아').
 * 값이 같은 줄이 있을 때는 카드 다음 말풍선(pickSentence — '…중 후기가 가장 많은 곳은')이 말하고, 줄마다 '후기 N개'가 보인다. 규칙 시험: scripts/rule-card-text-plain.test.ts 9
 */
export function orderText(ranked: Pick<Ranked<unknown>, "ordered">): string {
  return ranked.ordered ? PICK_TEXT.order.price : "";
}

const NATIVE = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
/** '세 곳' · '두 가지' · '11곳' */
const countWord = (n: number, places: boolean) => `${NATIVE[n] ? `${NATIVE[n]} ` : n}${places ? "곳" : "가지"}`;
const basisWord = (basis: VatBasis) => (basis === "included" ? PICK_TEXT.guide.included : basis === "excluded" ? PICK_TEXT.guide.excluded : "");
/** 괄호 안에 넣는 가격 글 — 끝 괄호는 쉼표로 편다('수수료 240,900원(공과금 155,000원 별도)' → '수수료 240,900원, 공과금 155,000원 별도') */
export const flatPrice = (price: string) => price.trim().replace(/\(([^()]*)\)$/, ", $1");
/** 'A과 B' · 'A, B과 C' — 낱말마다 받침을 본다 */
const joinAnd = (words: readonly string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")}${hasFinalConsonant(words.at(-2)!) ? "과" : "와"} ${words.at(-1)}`);
/** 모름 문장 속 줄 — '이름(가격[, 부가세 포함])' */
const rowWithBasis = (row: RankRow, basis: VatBasis) => `${row.name}(${[headPrice(row.price), basisWord(basis)].filter(Boolean).join(", ")})`;

/**
 * 카드 다음 말풍선의 길잡이 한 문장 — 픽이면 픽 문장(후기 문장은 그 줄이 후기 수가 있는 줄(둘 이상) 가운데 가장 많을 때만), 같은 값이면 같음 문장, 부가세 기준을 몰라 못 정하면 모름 문장.
 * 견줄 줄이 둘 이상이 아니면 빈 글. close: 같음 문장의 고르는 법 한 줄(서비스 · 종류 표의 tieClose — lib/providers/services.ts · 12차 B), 없으면 표의 전국 기본 줄.
 * 다른 종류 줄이 섞인 카드면 문장 앞에 견준 종류('주식회사 설립 중 …' — 12차 D)
 */
type SentenceOptions<T> = { close?: string; /** 줄의 곳 이름(표의 출처 이름 — 없으면 줄 이름) */ provider?: (row: T) => string; /** 종류의 '… 값' 말(표 products[].value — 없으면 '{종류} 값') */ value?: (kind: string) => string; /** 찾은 수 문장이 이미 '한 곳뿐'이라 말했다 — one 은 가장 낮은 값만 */ brief?: boolean };
/**
 * 종류가 섞인 카드(named)의 길잡이 — 픽 · 같음 · 모름 · 한 곳 문장 끝에도 다른 종류 줄을 왜 그대로 견줄 수 없는지 한 문장(하나 문장은 제 둘째 문장이 그 말).
 * 2026-12-10 점검 17차 13: 주식회사 설립 · 등기만 · 유한회사 · 설립 + 주소 줄이 함께인 카드에서 독립 판정이 '헷갈린다'고 했다
 */
export function pickSentence<T extends RankRow>(ranked: Ranked<T>, options: SentenceOptions<T> = {}): string {
  const core = pickCore(ranked, options);
  if (!core || ranked.verdict.kind === "single" || !ranked.apart?.length) return core;
  const valueOf = (kind: string) => options.value?.(kind) || fill(PICK_TEXT.guide.value, { kind });
  return `${core} ${apartLine(ranked.apart.map(valueOf))}`;
}
/** 한 업체 값이 아닌 줄 — 한 사이트의 안내 시세(count guide) · 범위('최저 … 최고' · '5만~10만 원') */
export const isGoingRate = (row: RankRow) => row.count === "guide" || RANGE.test(row.price);
/**
 * 업체 값 줄과 시세 · 범위 줄이 한 카드에 함께면 — 그 줄이 시세라 견주지 않았다는 한 문장(모두 시세면 빈 글: 찾은 수 문장이 이미 '안내하는 시세'라 말한다).
 * 2026-12-10 점검 17차 19: 크몽 시세 줄 '최저 3만 원 수준 · 평균 12만 원 정도'가 '가장 저렴해요' 픽(123,750원)보다 낮아 보였는데 아무 말이 없었다
 */
export function goingRateLine(rows: readonly RankRow[]): string {
  const rates = rows.filter(isGoingRate);
  if (!rates.length || rates.length === rows.length) return "";
  return fill(PICK_TEXT.guide.goingRate, { names: joinAnd([...new Set(rates.map((row) => row.name))]) });
}
/**
 * 다른 종류 줄이 함께 보일 때 한 문장 — '종류가 다른 줄은 맡기는 일이 달라서 값을 바로 비교하기는 어려워요.'(표 guide.singleOthers).
 * 다른 종류 이름은 늘어놓지 않는다 — 카드가 종류 이름 줄로 이미 보여 준다(2026-12-11 점검 26차 C · scripts/rule-mixed-kind-plain.test.ts). 다른 종류가 없으면 빈 글
 */
function apartLine(values: readonly string[]): string {
  return values.some(Boolean) ? PICK_TEXT.guide.singleOthers : "";
}
function pickCore<T extends RankRow>(ranked: Ranked<T>, options: SentenceOptions<T> = {}): string {
  const first = ranked.rows[0];
  if (!first) return "";
  const verdict = ranked.verdict;
  const kindIn = ranked.named ? fill(PICK_TEXT.kind.in, { kind: ranked.named }) : "", kindInTie = ranked.named ? fill(PICK_TEXT.kind.inTie, { kind: ranked.named }) : "";
  if (verdict.kind === "tie") {
    const price = verdict.price, count = countWord(verdict.count, verdict.places);
    const lead = `${kindIn}${fill(PICK_TEXT.guide.tie, { priceIgo: `${price}${hasFinalConsonant(price) ? "이고" : "고"}`, countIga: withIGa(count) })}`;
    return [lead, options.close || PICK_TEXT.guide.national, verdict.fewReviews ? PICK_TEXT.guide.fewReviews : ""].filter(Boolean).join(" ");
  }
  if (verdict.kind === "unsure") {
    const a = rowWithBasis(verdict.first, verdict.firstVat), b = rowWithBasis(verdict.second, verdict.secondVat);
    const firstIeyo = `${withIeyo(a)}.`;
    return kindIn + fill(verdict.lower ? PICK_TEXT.guide.unsureFirst : PICK_TEXT.guide.unsureSecond, { firstIeyo, secondEun: `${b}${hasFinalConsonant(b) ? "은" : "는"}` });
  }
  // 곳 이름 — 표에 등록된 출처면 그 이름. 아니면 (하나) 는 줄 이름, (한 곳) 은 카드 줄에 보이는 사이트 이름(줄 이름은 한 곳의 이름이 아니다)
  const providerOf = (row: T, site = false) => options.provider?.(row) || (site && hostOf(row.url)) || row.name;
  const valueOf = (kind: string) => options.value?.(kind) || fill(PICK_TEXT.guide.value, { kind });
  if (verdict.kind === "single") {
    const values = { provider: providerOf(verdict.row), price: flatPrice(verdict.row.price) };
    const lead = ranked.named ? fill(PICK_TEXT.guide.single, { ...values, value: valueOf(ranked.named) }) : fill(PICK_TEXT.guide.singleBasis, values);
    return `${lead} ${apartLine(verdict.others.map(valueOf)) || PICK_TEXT.guide.singleOthersBasis}`;
  }
  if (verdict.kind === "one") {
    const lowest = fill(PICK_TEXT.guide.oneBrief, { rowIeyo: withIeyo(`${verdict.row.name}(${flatPrice(verdict.row.price)})`) });
    if (options.brief) return lowest;
    return `${fill(PICK_TEXT.guide.one, { value: ranked.named ? `${valueOf(ranked.named)} ` : "", count: countWord(verdict.count, false), provider: providerOf(verdict.row, true) })} ${lowest}`;
  }
  if (!ranked.pick) return "";
  const vat = Boolean(ranked.pick.vat);
  // 한 업체의 지점 — 업체 이름 + 지점이 같은 값 + 고르는 법(알약은 그 업체의 첫 지점 줄)
  if (ranked.pick.brand) {
    const { name, count } = ranked.pick.brand;
    const lead = `${kindIn}${withIeyo(fill(vat ? PICK_TEXT.say.cheapestVat : PICK_TEXT.say.cheapest, { price: headPrice(first.price), name }))}.`;
    return [lead, fill(PICK_TEXT.guide.branches, { count: NATIVE[count] || String(count) }), options.close || PICK_TEXT.guide.national].join(" ");
  }
  if (ranked.pick.area) return `${kindInTie}${withIeyo(fill(vat ? PICK_TEXT.say.tieAreaVat : PICK_TEXT.say.tieArea, { price: headPrice(first.price), name: first.name, area: ranked.pick.area }))}.`;
  if (ranked.pick.tie) return `${kindInTie}${withIeyo(fill(ranked.pick.only ? (vat ? PICK_TEXT.say.tieReviewedVat : PICK_TEXT.say.tieReviewed) : vat ? PICK_TEXT.say.tieVat : PICK_TEXT.say.tie, { price: headPrice(first.price), name: first.name }))}.`;
  const lead = `${kindIn}${withIeyo(fill(vat ? PICK_TEXT.say.cheapestVat : PICK_TEXT.say.cheapest, { price: first.price, name: first.name }))}.`;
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
