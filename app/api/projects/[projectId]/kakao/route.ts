import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedIdentity, requireGuestIdentity } from "../../../../../lib/api-auth";
import { csKakaoEnabled } from "../../../../../lib/cs-kakao/config";
import { KAKAO_ROUTE_MESSAGES } from "../../../../../lib/cs-kakao/copy";
import { KAKAO_HEADERS, kakaoFail, kakaoFailure } from "../../../../../lib/cs-kakao/http";
import { connectKakao, disconnectKakao, saveKakaoKey, kakaoConnectionState } from "../../../../../lib/cs-kakao/server";
import { enforceRateLimit } from "../../../../../lib/rate-limit";

/*
 * 카카오톡 채널 연결(lib/cs-kakao/server.ts) — 사장님만. 스위치 CS_KAKAO_ENABLED 가 꺼지면 모든 메서드가 404(없던 길과 같다). AI 를 부르지 않는다.
 *   GET    연결 상태(받는 주소 · 헤더 값 · 받기 시작했는지 · 보내기 키 상태 · AI 답 초안 켬)
 *   POST   연결 시작 — 로그인한 계정만. 받는 주소 · 헤더 값을 만든다(이미 있으면 그대로)
 *   PUT    { key } 보내기 키(REST API 키) 저장(봉인해서만 둔다 · 다시 보여 주지 않는다)
 *   DELETE 연결 끊기 — 받은 카카오 대화도 지운다
 * 키 · 주소는 기록(로그)에 남기지 않는다. 한국어 한 줄은 lib/cs-kakao/copy.ts 에서 읽는다.
 */
const keySchema = z.object({ key: z.string().max(400) }).strict();
type Context = { params: Promise<{ projectId: string }> };

export async function GET(request: Request, context: Context) {
  if (!csKakaoEnabled()) return kakaoFail("KAKAO_OFF", 404);
  try {
    const { projectId } = await context.params;
    const identity = await requireGuestIdentity();
    return NextResponse.json({ kakao: await kakaoConnectionState(projectId, identity.hash, new URL(request.url).origin) }, { headers: KAKAO_HEADERS });
  } catch (error) {
    return kakaoFailure(error);
  }
}

export async function POST(request: Request, context: Context) {
  if (!csKakaoEnabled()) return kakaoFail("KAKAO_OFF", 404);
  const limited = await enforceRateLimit("kakao-connect", request, { limit: 20, windowMs: 10 * 60_000, message: KAKAO_ROUTE_MESSAGES.KAKAO_FAILED });
  if (limited) return limited;
  try {
    const { projectId } = await context.params;
    const identity = await requireAuthenticatedIdentity();
    return NextResponse.json({ kakao: await connectKakao(projectId, identity, new URL(request.url).origin) }, { headers: KAKAO_HEADERS });
  } catch (error) {
    return kakaoFailure(error);
  }
}

export async function PUT(request: Request, context: Context) {
  if (!csKakaoEnabled()) return kakaoFail("KAKAO_OFF", 404);
  const limited = await enforceRateLimit("kakao-key", request, { limit: 20, windowMs: 10 * 60_000, message: KAKAO_ROUTE_MESSAGES.KAKAO_FAILED });
  if (limited) return limited;
  const parsed = keySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return kakaoFail("INVALID_REQUEST", 400);
  try {
    const { projectId } = await context.params;
    const identity = await requireGuestIdentity();
    return NextResponse.json({ kakao: await saveKakaoKey(projectId, identity.hash, parsed.data.key, new URL(request.url).origin) }, { headers: KAKAO_HEADERS });
  } catch (error) {
    return kakaoFailure(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  if (!csKakaoEnabled()) return kakaoFail("KAKAO_OFF", 404);
  try {
    const { projectId } = await context.params;
    const identity = await requireGuestIdentity();
    return NextResponse.json({ kakao: await disconnectKakao(projectId, identity.hash) }, { headers: KAKAO_HEADERS });
  } catch (error) {
    return kakaoFailure(error);
  }
}
