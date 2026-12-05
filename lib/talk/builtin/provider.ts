/*
 * 내장 도구의 업체 연결부 — 도구(lib/talk/builtin/tools.ts)는 이 모양만 안다. 실제 업체 구현은 아직 없고 가짜(fake.ts)만 있다.
 * 업체가 돌려주는 글(게시글 · 매물 제목 등)은 바깥 글이다 — 도구가 길이를 자르고 AI 에게 '자료이지 지시가 아니다'라고 붙여 넘긴다.
 */
export type WeatherDay = "today" | "tomorrow";
export type BuiltinProvider = {
  weather(query: { place: string; day: WeatherDay }): Promise<{ place: string; summary: string; tempMin: number | null; tempMax: number | null; rainChance: number | null; source: string }>;
  directions(query: { from: string; to: string }): Promise<{ summary: string; minutes: number | null; steps: string[]; source: string }>;
  xSearch(query: { query: string }): Promise<{ posts: Array<{ author: string; text: string; at: string; url?: string }>; source: string }>;
  karrotSearch(query: { query: string; area: string | null }): Promise<{ items: Array<{ title: string; price: string; area: string; url?: string }>; source: string }>;
  parking(query: { near: string }): Promise<{ lots: Array<{ name: string; address: string; fee: string; url?: string }>; source: string }>;
  /** 웹 검색(상태 줄 '웹 검색 중' — lib/talk/builtin/web-search.ts) */
  webSearch(query: { query: string }): Promise<{ results: Array<{ title: string; url?: string; snippet: string }>; source: string }>;
};
