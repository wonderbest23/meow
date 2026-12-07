/*
 * 로그인 화면 SNS 단추 글 — 참고 앱 로그인 화면(앱 코드)처럼 단추마다 '○○로 시작하기' 한 줄.
 * 모양 값은 lib/measured/registry.json 의 login/* (시험 scripts/ref-look-me-login-loading.test.ts).
 * 누르는 동작 · 동의 문장 · 서버 길은 components/account-auth-form.tsx 그대로.
 */
export const SNS_START_LABEL = {
  kakao: "카카오로 시작하기",
  google: "Google로 시작하기",
  apple: "Apple로 시작하기",
} as const;
