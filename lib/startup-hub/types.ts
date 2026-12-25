import type { ShowcaseCategoryId } from "../explore/showcase-data";

/** 분야 — 사업 구경의 업종과 같은 번호를 쓴다(맞춤 순서가 두 화면에서 같이 배운다) */
export type HubField = ShowcaseCategoryId;
/**
 * 출처 — 손님에게 보이는 모든 사실에 붙는다.
 *   date       자료가 나온 날(자료에 적힌 날)
 *   checkedAt  우리가 출처를 열어 확인한 날 · recheckBy 다시 확인할 날(지나면 화면에서 빠진다 — text.ts hubFresh. 배우기 답도 같은 규칙: lessons.ts)
 *   use        text = 글을 가져와도 되는 자료(공공누리 제1유형) · fact = 이름 · 숫자 · 날짜와 링크만 · paper = 논문(결론 한 줄은 우리 말, 서지 · DOI)
 */
export type HubSource = { name: string; url: string; date: string; checkedAt: string; recheckBy: string; use: "text" | "fact" | "paper" };
export type HubCase = {
  id: string; kind: "first" | "award" | "unicorn" | "listed"; field: HubField; name: string; place?: string; line: string;
  figure: { value: string; label: string }; /** 순서에 쓰는 날(YYYY-MM-DD) */ day: string; facts: readonly string[]; caution?: string; todo?: string; source: HubSource;
};
export type HubStat = { id: string; value: string; label: string; note?: string; source: HubSource };
export type HubPaper = { id: string; title: string; line: string; figure?: string; cite: string; caution?: string; /** 읽기 좋은 때 */ stage: "idea" | "prep" | "open"; source: HubSource };
export type HubPlace = { id: string; name: string; line: string; url: string; source: HubSource };
export type HubLesson = { id: string; title: string; /** 확인된 사업 사실(data/business-facts)의 번호 */ fact: string; todo?: string; stage: "idea" | "prep" | "open" };
