import { NextResponse } from "next/server";
import { KAKAO_ROUTE_MESSAGES, type KakaoRouteCode } from "./copy";

/*
 * 카카오 사장님 길(app/api/projects/[projectId]/kakao/**)이 같이 쓰는 답 모양 — 상태 이름(영문) + 한국어 한 줄(copy.ts).
 * 키 · 주소 · 손님 글은 기록(로그)에 남기지 않는다. 모르는 실패는 이름 모양일 때만 이름을, 아니면 unknown 만 적는다.
 */
export const KAKAO_HEADERS = { "Cache-Control": "private, no-store" } as const;
export const kakaoFail = (code: KakaoRouteCode, status: number) => NextResponse.json({ error: { code, message: KAKAO_ROUTE_MESSAGES[code] } }, { status, headers: KAKAO_HEADERS });

const STATUS: Partial<Record<KakaoRouteCode, number>> = {
  KAKAO_OFF: 404,
  PROJECT_NOT_FOUND: 404,
  THREAD_NOT_FOUND: 404,
  NOT_CONNECTED: 409,
  ACCOUNT_LOGIN_REQUIRED: 401,
  VAULT_UNAVAILABLE: 503,
  KEY_FORMAT: 400,
  KEY_MISSING: 409,
  KEY_INVALID: 409,
  NOT_FRIEND: 409,
  WALLET: 409,
  SETUP: 409,
  TEXT_EMPTY: 400,
  TEXT_TOO_LONG: 400,
  SEND_UNKNOWN: 502,
  SEND_BUSY: 409,
  SEND_FAILED: 502,
};

export function kakaoFailure(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  const status = STATUS[code as KakaoRouteCode];
  if (status) return kakaoFail(code as KakaoRouteCode, status);
  console.warn("[cs-kakao]", JSON.stringify({ event: "route_failed", code: /^[A-Z_]{3,40}$/.test(code) ? code : "unknown" }));
  return kakaoFail("KAKAO_FAILED", 500);
}
