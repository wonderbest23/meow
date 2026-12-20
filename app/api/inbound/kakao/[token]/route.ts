import { NextResponse } from "next/server";
import { readCappedText } from "../../../../../lib/cs-talktalk/inbound";
import { KAKAO_HEADER_NAME, KAKAO_LIMITS } from "../../../../../lib/cs-kakao/config";
import { KAKAO_CUSTOMER } from "../../../../../lib/cs-kakao/copy";
import { skillResponse } from "../../../../../lib/cs-kakao/events";
import { handleKakaoInbound, kakaoInboundOpen } from "../../../../../lib/cs-kakao/inbound";

/*
 * 카카오 챗봇 스킬 주소(lib/cs-kakao/inbound.ts) — 로그인 없는 공개 길.
 *   주소 끝 열쇠 모양이 틀리거나 스위치(CS_KAKAO_ENABLED)가 꺼지면 무엇을 보내도 404(몸을 읽기 전에 — 크기 검사보다 먼저).
 *   몸이 64KB(바이트)를 넘으면 413. 열쇠 · 헤더 비밀 값 · 봇 번호가 맞지 않으면 404.
 *   맞으면 스킬 응답 2.0(카카오는 5초 안에 기다린다) — 정해 둔 한 줄만. 저장이 실패하면 '받지 못했어요'(받았다고 하지 않는다).
 *   손님 글 · 열쇠 · 비밀 값 · 사용자 값은 기록(로그)에 남기지 않는다. 이 길은 AI 를 부르지 않는다.
 */
const headers = { "Cache-Control": "no-store" };
type Context = { params: Promise<{ token: string }> };

export async function POST(request: Request, context: Context) {
  const { token } = await context.params;
  if (!kakaoInboundOpen(token)) return new NextResponse(null, { status: 404, headers });
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > KAKAO_LIMITS.bodyBytes) return new NextResponse(null, { status: 413, headers });
  const raw = await readCappedText(request, KAKAO_LIMITS.bodyBytes);
  if (raw === null) return new NextResponse(null, { status: 413, headers });
  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { body = null; }
  try {
    const result = await handleKakaoInbound(token, request.headers.get(KAKAO_HEADER_NAME), body);
    return result.body ? NextResponse.json(result.body, { status: result.status, headers }) : new NextResponse(null, { status: result.status, headers });
  } catch (error) {
    const code = error instanceof Error && /^[A-Z_]{3,40}$/.test(error.message) ? error.message : "unknown";
    console.warn("[cs-kakao]", JSON.stringify({ event: "inbound_failed", code }));
    return NextResponse.json(skillResponse({ texts: [KAKAO_CUSTOMER.busy], buttons: false }), { status: 200, headers });
  }
}
