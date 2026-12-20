import { AI_CONSENT_DECLINED_CODE, AI_CONSENT_MESSAGES, AI_CONSENT_REQUIRED_CODE } from "../consent/ai-routes";
import { TALK_CONNECT, TALK_ROUTE_MESSAGES, TALK_UI, type TalkRouteCode } from "./copy";

/*
 * 사장님 화면(톡톡 대화 칸 · 연결 칸)의 실패 답 → 한 줄. 한 곳에서만 정한다.
 *   AI 동의를 하지 않음 → 앱 공용 문구(lib/consent/ai-routes.ts) · 길이 돌려준 코드 → copy.ts 의 그 줄 · 로그인 풀림 → 로그인 줄 · 나머지 → 잠시 뒤
 * 길이 준 message 글은 쓰지 않는다 — 코드로만 고른다(화면에 오는 말은 늘 이 표의 말이다).
 */
export function talkFailureLine(status: number, body: unknown): string {
  const value = (body && typeof body === "object" ? body : {}) as { code?: unknown; error?: unknown };
  const nested = value.error && typeof value.error === "object" ? (value.error as { code?: unknown }).code : undefined;
  const code = value.code ?? nested;
  if (status === 403 && (code === AI_CONSENT_DECLINED_CODE || code === AI_CONSENT_REQUIRED_CODE)) return AI_CONSENT_MESSAGES.declined;
  if (typeof code === "string" && Object.prototype.hasOwnProperty.call(TALK_ROUTE_MESSAGES, code)) return TALK_ROUTE_MESSAGES[code as TalkRouteCode];
  if (status === 401) return TALK_UI.loginAgain;
  return TALK_CONNECT.failed;
}

/** 화면의 요청이 실패했을 때 던지는 것 — 보여 줄 한 줄과 코드를 들고 간다 */
export class TalkRequestFailed extends Error {
  constructor(readonly line: string, readonly code: string | null) { super("talktalk request failed"); }
}
export const talkLineOf = (error: unknown) => (error instanceof TalkRequestFailed ? error.line : TALK_CONNECT.failed);
export const talkCodeOf = (error: unknown) => (error instanceof TalkRequestFailed ? error.code : null);

/** 길 부르기 — 실패면 한 줄을 든 TalkRequestFailed 를 던진다 */
export async function talkRequest<T>(url: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown): Promise<T> {
  const response = await fetch(url, { method, cache: "no-store", headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json().catch(() => null) as { error?: { code?: unknown } } | null;
  if (!response.ok) {
    const code = typeof data?.error?.code === "string" ? data.error.code : null;
    throw new TalkRequestFailed(talkFailureLine(response.status, data), response.status === 404 && code === "TALKTALK_OFF" ? "TALKTALK_OFF" : code);
  }
  return data as T;
}
