import { webAppOnlyBlocks } from "../landing/app-download";

/*
 * 옛 설정 주소(/plan/settings · /plan/settings/devices · 닫은 /plan/my/character · /plan/my/app-prefs)가 가는 곳 — 설정 첫 화면은 '내 설정'(/plan/my) 하나다(2026-12-29 화면 점검: 같은 일을 하는 설정 화면이 둘이고 모양도 달랐다).
 *   내 설정을 열 수 있는 계정   → /plan/my
 *   그 밖(대화가 닫힌 계정 · 로그인 전 · 웹은 앱으로만이라 내 설정이 막힌 웹) → /plan/me — 결제 내역 · 환불 요청 · 로그아웃 · 회원 탈퇴가 다 있고 늘 열려 있다
 * 순수 함수(문 결과와 기기 표시만 받는다). 규칙 시험: scripts/settings-row.test.ts
 */
export function settingsHome(open: boolean, userAgent: string | null, env: Record<string, string | undefined> = process.env): "/plan/my" | "/plan/me" {
  return open && !webAppOnlyBlocks({ pathname: "/plan/my", userAgent, env }) ? "/plan/my" : "/plan/me";
}
