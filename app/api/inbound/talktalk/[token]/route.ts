import { NextResponse } from "next/server";
import { TALKTALK_LIMITS } from "../../../../../lib/cs-talktalk/config";
import { handleTalkInbound, readCappedText, talkInboundOpen } from "../../../../../lib/cs-talktalk/inbound";

/*
 * 네이버 톡톡 챗봇 API 가 이벤트를 보내는 주소(lib/cs-talktalk/inbound.ts) — 로그인 없는 공개 길.
 *   주소 끝 열쇠 모양이 틀리거나 스위치(CS_TALKTALK_ENABLED)가 꺼지면 무엇을 보내도 404(몸을 읽기 전에 — 크기 검사보다 먼저).
 *   몸이 64KB(바이트)를 넘으면 413 — 길이 머리말이 없어도 읽으며 재고, 넘으면 더 읽지 않는다. 맞는 모양인데 없는 열쇠도 404.
 *   그 밖에는 늘 200(톡톡은 5초 안에 200 을 기다린다) — 안내 · 거절 확인이 있으면 같은 응답 몸에 send 이벤트로 싣는다.
 *   손님 글 · 열쇠 · 사용자 값은 기록(로그)에 남기지 않는다. 이 길은 AI 를 부르지 않는다.
 */
const headers = { "Cache-Control": "no-store" };
type Context = { params: Promise<{ token: string }> };

export async function POST(request: Request, context: Context) {
  const { token } = await context.params;
  if (!talkInboundOpen(token)) return new NextResponse(null, { status: 404, headers });
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > TALKTALK_LIMITS.bodyBytes) return new NextResponse(null, { status: 413, headers });
  const raw = await readCappedText(request, TALKTALK_LIMITS.bodyBytes);
  if (raw === null) return new NextResponse(null, { status: 413, headers });
  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { body = null; }
  try {
    const result = await handleTalkInbound(token, body);
    return result.body ? NextResponse.json(result.body, { status: result.status, headers }) : new NextResponse(null, { status: result.status, headers });
  } catch (error) {
    const code = error instanceof Error && /^[A-Z_]{3,40}$/.test(error.message) ? error.message : "unknown";
    console.warn("[cs-talktalk]", JSON.stringify({ event: "inbound_failed", code }));
    return new NextResponse(null, { status: 200, headers });
  }
}
