import TABLE from "../../data/talk/paid-offers.json";
import { PACKAGE_AMOUNT } from "../payments/domain";

/*
 * 돈이 드는 것과 값이 보이는 자리 — 표 한 곳(data/talk/paid-offers.json)을 카드 줄 · AI 지침 · 도구 설명이 같이 읽는다.
 * 2026-12-20 손님 대화 점검: AI 글이 플랫폼을 가리지 않고 '값은 카드에 보여요'라고 했다 — 카드에 값이 그려지는 곳은 웹뿐이다(앱은 결제 화면에서).
 *   대화 서버는 요청한 기기를 모르므로 AI 글은 모든 플랫폼에 공통인 자리만 말한다(priceWhere). 공통 자리가 없으면 자리를 말하지 않게 한다.
 * 규칙 시험: scripts/rule-talk-steers-to-business.test.ts ⑦
 */
export type Platform = "web" | "ios" | "android";
export const PLATFORMS: readonly Platform[] = ["web", "ios", "android"];
export type PricePlace = keyof typeof TABLE.places;
export type PaidOffer = { id: string; label: string; paid: boolean; product?: string; tools: string[]; cardLine?: string; shown?: Record<Platform, PricePlace[]> };
export const PAID_OFFERS: readonly PaidOffer[] = TABLE.offers as PaidOffer[];
export const PRICE_PLACES: Readonly<Record<PricePlace, string>> = TABLE.places;

export function paidOffer(id: string): PaidOffer {
  const offer = PAID_OFFERS.find((item) => item.id === id);
  if (!offer) throw new Error(`data/talk/paid-offers.json 에 '${id}' 가 없어요`);
  return offer;
}

/** 모든 플랫폼에서 값이 그려지는 자리(교집합) · 한 플랫폼에서라도 그려지는 자리(합집합) */
export function pricePlaces(id: string): { everywhere: PricePlace[]; somewhere: PricePlace[] } {
  const shown = paidOffer(id).shown;
  if (!shown) return { everywhere: [], somewhere: [] };
  const lists = PLATFORMS.map((platform) => shown[platform] ?? []);
  const somewhere = [...new Set(lists.flat())];
  return { everywhere: somewhere.filter((place) => lists.every((list) => list.includes(place))), somewhere };
}

/** AI 글에 넣는 값 자리 절(영어) — 모든 플랫폼 공통 자리만 말하고, 몇 플랫폼에만 있는 자리는 말하지 말라고 한다. 공통 자리가 없으면 자리를 말하지 말라고만 */
export function priceWhere(id: string): string {
  const { everywhere, somewhere } = pricePlaces(id);
  const names = (places: readonly PricePlace[], join: string) => places.map((place) => PRICE_PLACES[place]).join(join);
  if (!everywhere.length) return "do not say where its price is shown";
  const only = somewhere.filter((place) => !everywhere.includes(place));
  return `its price is shown on ${names(everywhere, " and ")} before anything is paid${only.length ? ` - do not say it is shown on ${names(only, " or ")}` : ""}`;
}

/** 지침의 값 문장 — 돈이 드는 것마다 이름과 값 자리, 끝에 '값을 기억으로 말하지 않는다' */
export function paidOffersLine(): string {
  const paid = PAID_OFFERS.filter((offer) => offer.paid);
  const names = paid.map((offer, index) => (index ? offer.label.charAt(0).toLowerCase() + offer.label.slice(1) : offer.label));
  const head = `${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]} ${names.length > 1 ? "are" : "is"} paid.`;
  return [head, ...paid.map((offer) => `${offer.label}: ${priceWhere(offer.id)}.`), "Never quote a price from memory."].join(" ");
}

/** 사업계획서 고르는 카드의 아래 줄 — 그 플랫폼의 카드에 값이 그려질 때만 값(전체 N원). platform 을 아직 모르면(서버 그림) 값 없이 */
export function planOfferLine(platform: Platform | null): string {
  const offer = paidOffer("plan");
  const line = offer.cardLine ?? "";
  return platform && offer.shown?.[platform]?.includes("card") ? `${line} · 전체 ${PACKAGE_AMOUNT.toLocaleString("ko-KR")}원` : line;
}
