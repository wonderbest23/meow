/*
 * 앱 · 서비스 연결 화면 주소 한 곳 — 아무것도 가져오지 않는 끝 모듈이라 서비스 표 · 설정 표(lib/agent/*)가 불러도 서로 물고 도는 일이 없고,
 * lib/agent 안에 있어 작업 서버 이미지에도 들어간다(scripts/agent-autonomy.test.ts 6).
 * 화면 · 시험은 lib/connect/apps.ts 의 APPS_HREF(같은 값을 다시 내보낸다)를 쓴다. 규칙 시험: scripts/rule-apps-one-screen.test.ts
 */
export const APPS_HREF = "/plan/my/apps";
