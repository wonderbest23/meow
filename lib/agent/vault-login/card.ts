/*
 * 금고형 로그인 카드의 글 — 참고 앱 실측(저장소 밖 명세 10 §12-10 대기 · 펼침 · 접힘, §12-1 답한 뒤 알약, §12-13 대체된 옛 카드)의 '역할'을 우리 말로. 원문은 옮기지 않는다.
 * 화면(components/agent-vault-login-card.tsx)과 시험(scripts/agent-vault-login.test.ts)이 이 표 하나를 쓴다.
 */
export const VAULT_CARD_TEXT = {
  /** 입력칸 자리글 ① ② (12-10) */
  username: "아이디, 이메일 또는 전화번호",
  password: "비밀번호",
  /** 2단계 인증 키(선택) — 연결된 앱의 사이트 관리 화면(명세 03 L052 · L227). 카드에는 없다 */
  totp: "2단계 인증 키(선택)",
  /** 가운데 글 단추 + 떠 있는 메뉴 두 줄(12-10-b) — 고르면 그 말이 손님 말로 대화에 간다 */
  forgot: "로그인 정보가 기억나지 않나요?",
  forgotUsername: "아이디나 이메일이 기억나지 않아요",
  forgotPassword: "비밀번호를 모르겠어요",
  /** 아이디 · 비밀번호 말고 손님이 직접 로그인하는 길 — 늘 보이는 한 줄, 누르면 같은 요청을 화면 넘겨받기로 연다(사이트 소셜 단추를 읽기 전의 대신 길 — lib/agent/vault-login/other-way.ts) */
  otherWay: "다른 방법으로 로그인(네이버 · 카카오 등)",
  /** 저장 칸(우리 추가 — 2026-12-08 사장님: 저장은 손님이 체크했을 때만). 기본은 꺼짐 — 고르지 않으면 이번 로그인에만 쓰고 버린다. 골라도 사이트가 로그인을 받아 준 뒤에만 저장(trial.ts) */
  remember: "다음에도 쓰게 로그인 정보 저장",
  /** 큰 단추(12-10) */
  submit: "로그인",
  /** 맨 아래 안내 상자 두 줄(12-10) — 누르면 앱 안 '맡긴 정보는 이렇게 다뤄요' 화면(lib/prefs/settings-menu.ts SAFETY_NOTE_HREF — 새 창으로 열지 않는다) */
  notice: "로그인 정보는 암호화되어 보호돼요. AI도 볼 수 없어요.",
  /** 답한 뒤 알약(12-1) — 사이트가 로그인을 받아 준 뒤에만 저장하므로(trial.ts) 답한 순간에는 '받았어요', 저장은 엔진이 확인한 뒤 일의 기록 한 줄 */
  saved: "로그인 정보를 저장했어요",
  sent: "로그인 정보를 받았어요",
  /** 대체된 옛 카드의 꼬리(12-13 — 자리가 모자라 '…'로 잘린다) */
  superseded: "가장 최근 카드에 답해 주세요",
  /** 접기 · 펼치기 단추 이름(화면 읽기 프로그램) */
  collapse: "접기",
  expand: "펼치기",
} as const;

/** 카드 제목 — '<사이트 이름> 로그인' 꼴(12-10). 사이트 이름은 호스트에서 www. 를 뗀 것 */
export function vaultCardTitle(site: string): string {
  const host = site.trim().toLowerCase().replace(/^www\./, "");
  return `${host || "사이트"} 로그인`;
}

/** 손님이 '기억나지 않나요' 메뉴에서 고른 줄 → 대화에 보낼 손님 말 */
export function vaultForgotSaid(which: "username" | "password"): string {
  return which === "username" ? VAULT_CARD_TEXT.forgotUsername : VAULT_CARD_TEXT.forgotPassword;
}
