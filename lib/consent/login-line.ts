import { APP_UA_MARK } from "../landing/app-download";
import { AI_CONSENT_VERSION } from "./ai-routes";

/*
 * 로그인 화면의 한 줄로 받는 AI 국외 이전 동의(2026-12-30 사장님: "챗 GPT는 저딴거 안하는데 왜 우리는 저렇게 해?" → "합치기").
 *   구글 · 카카오 단추 아래 'SNS로 계속하면 …에 동의해요' 줄을 보고 누르면 계정에 동의를 남기고, 로그인한 뒤에 묻는 화면(/account/ai-consent)을 띄우지 않는다.
 *   아이폰 앱만 이 줄 대신 그 화면에서 한 번 묻는다(앱 심사 5.1.2 — 남의 회사 AI 로 보내기 전 분명한 허락).
 *   이메일 가입은 가입 양식의 동의 줄 그대로(components/account-auth-form.tsx).
 * 화면(client)과 로그인 길(server)이 같이 쓴다. 기록하는 규칙은 ai-consent-service.ts recordLoginConsent, 시험은 scripts/rule-login-line-consent.test.ts.
 */
/** 줄에 적는 받는 회사와 나라 — 처리방침 자료(aiTransferNotice)와 같은지 시험이 본다. 로그인 화면이 처리방침 전체를 싣지 않게 글만 둔다. 괄호 안과 뒤의 조사가 다음 줄로 떨어지지 않게 안 나뉘는 빈칸 · 붙임 글자 */
export const AI_LOGIN_LINE_TO = "(Anthropic·OpenAI,\u00a0미국)\u2060";
/** 카카오는 바깥에 다녀온다 — 줄을 보고 눌렀다는 표시를 돌아와 로그인할 때까지만(10분) 둔다. 단추가 직접 남긴다: 주소에 실으면 줄을 못 본 사람이 링크만 눌러도 남는다 */
export const AI_LOGIN_LINE_COOKIE = "oneul_ai_login_line", AI_LOGIN_LINE_PATH = "/api/auth/session";
export function loginLineCookie(protocol: string): string {
  return `${AI_LOGIN_LINE_COOKIE}=${AI_CONSENT_VERSION}; Path=${AI_LOGIN_LINE_PATH}; Max-Age=600; SameSite=Lax${protocol === "https:" ? "; Secure" : ""}`;
}

/** 요청에 실려 온 그 표시 — 없으면 null */
export function loginLineMark(cookieHeader: string | null): string | null {
  return new RegExp(`(?:^|;\\s*)${AI_LOGIN_LINE_COOKIE}=([^;]*)`).exec(cookieHeader ?? "")?.[1] ?? null;
}

/** 이 로그인이 그 줄을 보고 누른 것인가 — 화면이 보여 준 문구 버전이 지금 것이고, 아이폰 앱이 아니다(앱인데 안드로이드가 아니면 아이폰 앱으로 본다) */
export function loginLineShown(userAgent: string | null | undefined, shownVersion: unknown): boolean {
  const agent = userAgent ?? "";
  return shownVersion === AI_CONSENT_VERSION && !(agent.includes(APP_UA_MARK) && !/Android/i.test(agent));
}
