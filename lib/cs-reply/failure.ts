import { AI_CONSENT_DECLINED_CODE, AI_CONSENT_MESSAGES, AI_CONSENT_REQUIRED_CODE } from "../consent/ai-routes";
import { REPLY_UI } from "./copy";

/*
 * 사장님 화면(초안 칸 · 켜기 칸)의 실패 답 → 한 줄. 한 곳에서만 정한다(scripts/rule-inquiry-reply.test.ts 11).
 *   AI 동의를 하지 않음(카드에서 '동의하지 않음' · 카드를 닫음) → 앱 공용 문구(lib/consent/ai-routes.ts) — '잠시 뒤 다시'로 가리지 않는다
 *   로그인이 필요 → 로그인 줄 · 나머지 → 잠시 뒤
 * 공개 홈페이지 쪽은 이 파일을 가져오지 않는다(동의 표를 손님 화면에 싣지 않는다).
 */
export function replyFailureLine(status: number, body: unknown): string {
  const value = (body && typeof body === "object" ? body : {}) as { code?: unknown; error?: unknown };
  const nested = value.error && typeof value.error === "object" ? (value.error as { code?: unknown }).code : undefined;
  const code = value.code ?? nested;
  if (status === 403 && (code === AI_CONSENT_DECLINED_CODE || code === AI_CONSENT_REQUIRED_CODE)) return AI_CONSENT_MESSAGES.declined;
  if (status === 401 || code === "ACCOUNT_LOGIN_REQUIRED") return REPLY_UI.loginFirst;
  return REPLY_UI.tryLater;
}

/** 화면의 요청이 실패했을 때 던지는 것 — 보여 줄 한 줄을 들고 간다 */
export class ReplyRequestFailed extends Error {
  constructor(readonly line: string) { super("reply request failed"); }
}
export const failureLineOf = (error: unknown) => (error instanceof ReplyRequestFailed ? error.line : REPLY_UI.tryLater);
