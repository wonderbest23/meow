/*
 * 공개 홈페이지(/launch/주소)가 없거나 닫혀 있을 때 — 보는 사람은 가게 손님이다.
 * 사장님 도메인 쪽 같은 안내(app/customer-site/not-found.tsx)와 같은 컴포넌트 하나를 쓴다 — 같은 모양 · 같은 글(i18n 열쇠 site.missing.*) · 같은 나가는 주소.
 * 전체 404(app/not-found.tsx)의 '내 사업 보기' · 오늘창업 로고는 사장님용이라 여기선 보여 주지 않는다.
 * 다만 누를 곳이 하나도 없으면 막다른 화면이다(손님 여정 3회차 점검 6위) — 이 홈페이지를 만든 곳(오늘창업 첫 화면)으로 가는 길 하나.
 * 제목(메타데이터)은 page.tsx 의 generateMetadata 가 정한다. 규칙 시험: scripts/rule-leftover-look.test.ts L9 · scripts/rule-rest-v2.test.ts R6
 */
export { default } from "../../customer-site/not-found";
