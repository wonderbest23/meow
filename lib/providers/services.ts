import raw from "../../data/providers/services.json";
import type { ApplyKind } from "../apply/fields";

/*
 * 가격을 공개한 업체 찾기의 서비스 표 — 정본은 data/providers/services.json 한 곳(지침에 글로 넣지 않는다 — '지침 = 자료 표').
 * 2026-12-09 사장님: 세무사 · 비상주/소호 사무실 · 법무사 · 변리사 · 간판 · 카드 단말기 · 정책자금 · 통신판매업 신고 대행은 모두 같은 모양 —
 *   "창업자의 지역 + 필요한 서비스 → 가격을 공개한 근처 업체 찾기 → 비교 → 신청". 새 서비스는 표에 줄 하나(코드 없음). 표에 없는 서비스는 맨 끝 'other' 줄이 같은 길로 받는다.
 *   names     창업자가 쓰는 말(같은 뜻 말) — 가장 길게 맞는 줄이 이긴다(같으면 표 순서)
 *   queries   찾는 말 틀 — {region} = 창업자가 말한 지역, {service} = 창업자가 쓴 서비스 말(other 줄). regional 이면 적어도 하나에 {region}
 *   unit      가격으로 보는 단위(월 기장료 · 월 이용료 · 건당 수수료 · 기기 값 …) — 비교 카드 한 줄에 그대로
 *   cautions  늘 덧붙이는 주의 줄(부가세 별도 여부 · 약정 …)
 *   next      카드 다음 길 — tax · office = 이미 있는 신청 카드(lib/apply) · provider_page = 카드의 업체 줄을 누르면 그 업체 페이지
 *   noRank    순서는 가격 순일 뿐 고른 순서가 아니라고 카드에 적는다(세무사 — 세무사법 제2조의2, 소개 대가 없음 · 순위 없음)
 * 규칙 시험: scripts/rule-priced-providers.test.ts
 */
export type ServiceNext = ApplyKind | "provider_page";
export type PricedService = { id: string; label: string; names: string[]; regional: boolean; queries: string[]; unit: string; cautions: string[]; next: ServiceNext; noRank: boolean; emoji: string };

export const PRICED_SERVICES: readonly PricedService[] = (raw as { services: PricedService[] }).services;
export const FALLBACK_SERVICE_ID = "other";
/** 한 번 부를 때 찾는 말 상한 — 서버 웹 검색의 걸음당 상한(TALK_WEB_SEARCH_MAX_USES)과 같게 둔다(시험이 맞춰 본다). 손님 하루 검색 수 상한은 그대로 센다 */
export const PROVIDER_QUERIES_MAX = 3;
const SERVICE_WORDS_MAX = 20;

const squash = (value: string) => value.toLowerCase().replace(/[\s.,!?~·"'“”‘’()/-]/g, "");
const flat = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

export const fallbackService = (): PricedService => PRICED_SERVICES.find((row) => row.id === FALLBACK_SERVICE_ID)!;

/** 창업자의 서비스 말 → 표의 줄. 가장 길게 맞는 같은 뜻 말의 줄, 없으면 other */
export function matchService(words: unknown): PricedService {
  const said = squash(flat(words, 80));
  let best: { row: PricedService; length: number } | null = null;
  if (said) for (const row of PRICED_SERVICES) for (const name of row.names) {
    const needle = squash(name);
    if (needle && said.includes(needle) && (!best || needle.length > best.length)) best = { row, length: needle.length };
  }
  return best?.row ?? fallbackService();
}

/** 카드 · 줄에 쓰는 서비스 이름 — other 줄은 창업자가 쓴 말 */
export function serviceLabel(row: PricedService, words: unknown): string {
  const own = flat(words, SERVICE_WORDS_MAX);
  return row.label.replace("{service}", own || "서비스");
}

/** 찾는 말 — 표의 틀에 지역 · 서비스 말을 넣는다. 지역이 없으면 그 자리를 비운다. 같은 말은 한 번, PROVIDER_QUERIES_MAX 까지 */
export function serviceQueries(row: PricedService, region: string, words: unknown): string[] {
  const service = flat(words, SERVICE_WORDS_MAX) || "서비스";
  const out: string[] = [];
  for (const template of row.queries) {
    const query = template.replace("{region}", flat(region, 30)).replace("{service}", service).replace(/\s+/g, " ").trim();
    if (query && !out.includes(query)) out.push(query);
  }
  return out.slice(0, PROVIDER_QUERIES_MAX);
}
