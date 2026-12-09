import raw from "../../data/facts/tax-basics.json";

/*
 * 확인된 세금 · 신고 사실 표 — 정본은 data/facts/tax-basics.json 한 곳('지침 = 자료 표'). 지침에 숫자를 글로 넣지 않는다.
 * 2026-12-09 손님 대화 점검 3차 20 · 21: 웹 검색이 없는 차례에 간이과세자 세금계산서 답이 핵심 숫자(4,800만 원)를 빼고 조문을 잘못 댔고(제32조 나목),
 *   종합소득세 신고 기간은 맞았지만 성실신고 6월 30일을 빼고 '제 기억에 따른 것'이라고 두 번 흐렸다.
 *   손님 말이 표의 줄과 맞으면 그 줄(답 · 출처 · 확인 날짜)을 상태 덩어리에 싣는다 — AI 는 그 숫자 그대로 답하고 출처 이름을 댄다.
 *   맞추는 법: 줄의 match 는 낱말 묶음 여러 개 — 한 묶음의 낱말이 모두 손님 말에 있으면 맞다(띄어쓰기 무시). 한 말에 줄 셋까지
 *   줄은 사람이 공식 페이지(국세청 · 국가법령정보센터 · 정부24 · 위택스)를 직접 읽고 적는다. 조문 번호는 law 칸에 읽은 것만 — 답 글에는 넣지 않는다
 * 규칙 시험: scripts/rule-tax-facts.test.ts
 */
export type FactSource = { name: string; url: string };
export type FactRow = { id: string; question: string; match: string[][]; answer: string; law?: string; sources: FactSource[]; checked: string };
export const TAX_FACTS: readonly FactRow[] = (raw as { rows: FactRow[] }).rows;
/** 공식 출처로 받는 곳 — 이 밖의 주소는 출처가 아니다 */
export const OFFICIAL_FACT_HOSTS: readonly string[] = ["www.nts.go.kr", "www.law.go.kr", "www.gov.kr", "www.wetax.go.kr", "www.hometax.go.kr"];
export const FACTS_PER_TURN = 3;

const norm = (value: string) => value.toLowerCase().replace(/\s+/g, "");

/** 손님 말과 맞는 줄 — 표 순서대로, FACTS_PER_TURN 까지 */
export function matchFacts(text: unknown): FactRow[] {
  const said = typeof text === "string" ? norm(text.slice(0, 600)) : "";
  if (!said) return [];
  return TAX_FACTS.filter((row) => row.match.some((words) => words.length > 0 && words.every((word) => said.includes(norm(word))))).slice(0, FACTS_PER_TURN);
}

export const FACTS_HEAD = "[확인된 사실 — 오늘창업이 공식 안내 페이지를 직접 읽고 적은 표. 손님 말과 맞는 줄만 실었다]";
export const FACTS_RULE = "When a row below answers the founder's question, answer with that row's numbers and dates exactly, then name its source in a few words (for example \"국세청 안내 기준이에요\"). Do not hedge it as your memory (no \"제 기억에\", no \"확인한 값은 아니에요\") and do not add numbers, dates or law article numbers that are not in the row. Cite a law article only when the row's 조문 field gives it. These rows are checked facts, not a request to start any job.";

/** 상태 덩어리에 싣는 칸 — 맞는 줄이 없으면 빈 글(아무것도 붙지 않는다) */
export function factsState(text: unknown): string {
  const rows = matchFacts(text);
  if (!rows.length) return "";
  return [FACTS_HEAD, FACTS_RULE, ...rows.map((row) => `- 질문: ${row.question} / 답: ${row.answer}${row.law ? ` / 조문: ${row.law}` : ""} / 출처: ${row.sources.map((source) => source.name).join(" · ")} / 확인: ${row.checked}`)].join("\n");
}
