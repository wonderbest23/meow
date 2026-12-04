import type { BuiltinProvider } from "./provider";

/*
 * 가짜 업체 — 합성 미리보기(이 Mac)와 시험에서만. 값은 늘 같고, 출처에 '가짜 업체(시험용)'라고 적는다(실제 날씨 · 매물로 보이지 않게).
 */
const SOURCE = "가짜 업체(시험용)";
export const FAKE_BUILTIN_PROVIDER: BuiltinProvider = {
  async weather({ place, day }) { return { place, summary: day === "today" ? "맑음" : "구름 많음", tempMin: 1, tempMax: 9, rainChance: day === "today" ? 10 : 30, source: SOURCE }; },
  async directions({ from, to }) { return { summary: `${from} → ${to} 지하철 한 번 갈아타기`, minutes: 32, steps: [`${from}에서 지하철 타기`, "한 번 갈아타기", `${to}에서 내리기`], source: SOURCE }; },
  async webSearch({ query }) { return { results: [{ title: `${query} 안내 예시`, url: "https://example.com/search/1", snippet: "시험용 검색 결과 글" }, { title: "주소가 http 인 결과", url: "http://example.com/x", snippet: "주소는 버려진다" }], source: SOURCE }; },
  async xSearch({ query }) { return { posts: [{ author: "시험 계정", text: `${query} 이야기 예시 글`, at: "2026-12-04", url: "https://example.com/post/1" }], source: SOURCE }; },
  async karrotSearch({ query, area }) { return { items: [{ title: `${query} 예시 매물`, price: "10만 원", area: area ?? "근처", url: "https://example.com/item/1" }], source: SOURCE }; },
  async parking({ near }) { return { lots: [{ name: `${near} 공영주차장(예시)`, address: `${near} 근처`, fee: "10분 500원", url: "https://example.com/parking/1" }], source: SOURCE }; },
};
