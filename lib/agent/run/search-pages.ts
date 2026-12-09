/*
 * 읽기만 하려고 여는 공개 검색 결과 페이지 — 이름 붙인 허용 목록 한 곳(2026-12-09 손님 대화 점검 15: 수원 간판 견적을 찾으려고
 * search.naver.com 을 열려다 '네이버' 연결의 권한 칸(먼저 묻기)에 걸려 손님에게 승인 카드가 떴다 — 공개 검색 결과를 읽는 것은 그 연결(로그인 · 계정)을 쓰는 일이 아니다).
 *   여기 있는 페이지를 '여는' 걸음(navigate)만, 연결 권한 표의 '먼저 묻기'를 건너뛴다. 그 연결에서 꺼 둔 행동(하지 않기)은 그대로 막히고,
 *   손님이 고른 단계('다 물어보기')는 그대로 묻는다. 그 페이지 안에서 누르기 · 칸 채우기 · 다른 사이트로 가기는 지금처럼 모든 검사를 지난다.
 *   맞추는 법: https · 아이디 / 비밀번호 / 포트 칸 없음 · 호스트와 경로가 표와 글자 그대로(하위 도메인 · 비슷한 이름 · 다른 경로는 아니다). 쿼리는 무엇이든(찾는 말)
 * 규칙 시험: scripts/rule-search-page-no-ask.test.ts
 */
export const PUBLIC_SEARCH_PAGES: ReadonlyArray<{ name: string; host: string; path: string }> = [
  { name: "네이버 검색", host: "search.naver.com", path: "/search.naver" },
  { name: "다음 검색", host: "search.daum.net", path: "/search" },
  { name: "구글 검색", host: "www.google.com", path: "/search" },
  { name: "빙 검색", host: "www.bing.com", path: "/search" },
];

/** 이 주소가 허용 목록의 공개 검색 결과 페이지인가 */
export function isPublicSearchPage(raw: string): boolean {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  return PUBLIC_SEARCH_PAGES.some((page) => page.host === host && page.path === url.pathname);
}
