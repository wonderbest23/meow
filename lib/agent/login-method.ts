import type { SealedKind } from "./vault-sealed/store";

/*
 * 연결 상세의 '로그인 방법' 한 줄 — 그 손님 · 그 연결의 금고 줄 종류만 보고 정한다(값 · 암호문은 보지 않는다). 시험: scripts/connection-login-method.test.ts
 *   password  아이디 · 비밀번호 줄이 있다(금고형 로그인 카드로 맡김) → '아이디 / 비밀번호' + 값은 가림
 *   direct    로그인 상태만 있다(서버 브라우저에서 손님이 직접 로그인 — 간편 로그인 포함) → '직접 로그인'
 *   null      사이트 로그인 줄이 없다 → 줄을 그리지 않는다
 * 간편 로그인(다른 서비스 계정)의 수단 이름은 지금 금고 줄에 '어떤 길로 들어갔나' 칸이 없어 '직접 로그인'으로 묶인다 — 칸은 운영 표 변경이라 따로 묻는다.
 */
export type LoginMethod = { kind: "password" } | { kind: "direct" };

export function loginMethodOf(rows: ReadonlyArray<{ kind: SealedKind }>): LoginMethod | null {
  if (rows.some((row) => row.kind === "login")) return { kind: "password" };
  if (rows.some((row) => row.kind === "session")) return { kind: "direct" };
  return null;
}

/** 화면 글 — 상세 화면(app/plan/my/apps/[id]/AppDetail.tsx)은 이 표만 쓴다 */
export const LOGIN_METHOD_TEXT = {
  label: "로그인 방법",
  password: { value: "아이디 / 비밀번호", note: "값은 가려 두고 여기에도 보여 주지 않아요." },
  direct: { value: "직접 로그인", note: "서버 브라우저에서 한 번 직접 로그인했어요." },
} as const;

/** '맡긴 것' 줄 — 비밀번호를 맡겼으면 '받지 않아요'라고 하지 않는다 */
export function entrustedLine(login: LoginMethod | null): string {
  return login?.kind === "password"
    ? "아이디 · 비밀번호와 로그인 상태를 잠가서 둬요. AI도 값을 볼 수 없어요."
    : "서버 브라우저에 한 번 직접 로그인해 둔 상태만 잠가서 둬요. 비밀번호는 받지 않아요.";
}
