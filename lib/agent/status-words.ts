/*
 * 상태 한 줄 문구 — 참고 앱 실측 다섯 가지뿐(저장소 밖 명세 16 '정리' · 10 §3-1 · §12-5 · §12-9). 문구 원문이 짧은 일반 낱말이라 그대로 쓴다.
 *   thinking  생각 중…        두뇌가 다음 걸음을 고르는 동안(시작 · 걸음 사이). 다시 시도도 이 줄
 *   search    웹 검색 중      검색만 할 때(브라우저를 열지 않음)
 *   browse    웹 둘러보는 중  서버 브라우저에서 무엇이든 하는 동안(열기 · 읽기 · 누르기 · 적기 — 참고 앱은 나누지 않는다)
 *   command   명령 실행 중    브라우저 밖 작업(도구 실행)
 *   typing    입력 중…        답 말풍선을 쓰는 동안 — 답이 끝나거나 카드가 뜨면 사라진다
 * '생각 중 ↔ 웹 둘러보는 중'처럼 바뀌기만 하고 쌓이지 않는다. 화면은 이 글 그대로 그린다('…'를 덧붙이지 않는다).
 * 대화 엔진(lib/talk/engine.ts) · 도구 표(lib/talk/tools.ts) · 작업 서버(lib/agent/run/activity.ts · remote/service.ts) · 화면(Talk.tsx · agent-run-card.tsx)이 모두 이 표에서만 고른다.
 * 자리가 lib/agent 인 까닭: 작업 서버 이미지(ops/agent-runner/Dockerfile)는 lib/agent 만 담는다 — 작업 서버도 같은 표를 써야 한다.
 * 규칙 시험: scripts/status-words.test.ts
 */
export const STATUS_WORDS = {
  thinking: "생각 중…",
  search: "웹 검색 중",
  browse: "웹 둘러보는 중",
  command: "명령 실행 중",
  typing: "입력 중…",
} as const;
export type StatusWord = (typeof STATUS_WORDS)[keyof typeof STATUS_WORDS];
/** 도구를 실행하는 동안의 줄 — 검색 · 둘러보기 · 명령 실행 셋 중 하나 */
export type ToolStatusWord = typeof STATUS_WORDS.search | typeof STATUS_WORDS.browse | typeof STATUS_WORDS.command;
export const STATUS_LINES: readonly string[] = Object.values(STATUS_WORDS);
