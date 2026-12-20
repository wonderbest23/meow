import { AI_CONSENT_DECLINED_CODE, AI_CONSENT_MESSAGES, AI_CONSENT_REQUIRED_CODE } from "../consent/ai-routes";
import { KAKAO_CONNECT, KAKAO_ROUTE_MESSAGES, KAKAO_UI, type KakaoRouteCode } from "./copy";

/*
 * 사장님 화면(카카오 대화 칸 · 연결 칸)의 실패 답 → 한 줄. 한 곳에서만 정한다.
 * 길이 준 message 글은 쓰지 않는다 — 코드로만 고른다(화면에 오는 말은 늘 이 표의 말이다).
 */
export function kakaoFailureLine(status: number, body: unknown): string {
  const value = (body && typeof body === "object" ? body : {}) as { code?: unknown; error?: unknown };
  const nested = value.error && typeof value.error === "object" ? (value.error as { code?: unknown }).code : undefined;
  const code = value.code ?? nested;
  if (status === 403 && (code === AI_CONSENT_DECLINED_CODE || code === AI_CONSENT_REQUIRED_CODE)) return AI_CONSENT_MESSAGES.declined;
  if (typeof code === "string" && Object.prototype.hasOwnProperty.call(KAKAO_ROUTE_MESSAGES, code)) return KAKAO_ROUTE_MESSAGES[code as KakaoRouteCode];
  if (status === 401) return KAKAO_UI.loginAgain;
  return KAKAO_CONNECT.failed;
}

export class KakaoRequestFailed extends Error {
  constructor(readonly line: string, readonly code: string | null) { super("kakao request failed"); }
}
export const kakaoLineOf = (error: unknown) => (error instanceof KakaoRequestFailed ? error.line : KAKAO_CONNECT.failed);
export const kakaoCodeOf = (error: unknown) => (error instanceof KakaoRequestFailed ? error.code : null);

export async function kakaoRequest<T>(url: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown): Promise<T> {
  const response = await fetch(url, { method, cache: "no-store", headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json().catch(() => null) as { error?: { code?: unknown } } | null;
  if (!response.ok) {
    const code = typeof data?.error?.code === "string" ? data.error.code : null;
    throw new KakaoRequestFailed(kakaoFailureLine(response.status, data), code);
  }
  return data as T;
}
