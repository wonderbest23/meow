import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { PHONE_FAILURE_LINES, hangupCall, pollCall, startCall } from "../../../../lib/phone/service";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { phoneDeps } from "../../../../lib/talk/calls-server";
import { talkIdentity } from "../../../../lib/talk/server";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

/*
 * 전화 대행 — 승인 카드의 [걸기] 뒤(start) · 진행 읽기(poll) · 끊기(hangup). 화면은 통화표(서명)만 보낸다(lib/phone/ticket.ts).
 * 문: 로그인 + 운영자 + TALK_PHONE_ENABLED + 연결된 전화 업체(lib/talk/calls-server.ts) — 하나라도 없으면 404. 업체의 AI 가 상대와 말하므로 AI 국외 이전 동의 표에 있다.
 * 흐름 · 규칙: lib/phone/service.ts · scripts/talk-voice-phone.test.ts. 소리 · 녹음은 답에 없다.
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("talk-call", request, { limit: 90, windowMs: 60_000 });
  if (limited) return limited;
  const identity = await talkIdentity();
  const deps = await phoneDeps(identity);
  if (!identity || !deps) return NextResponse.json({ error: { code: "NOT_FOUND", message: "찾을 수 없어요." } }, { status: 404, headers: NO_STORE });
  const body = (await readBoundedJson(request, 12_000).catch(() => null)) as { action?: unknown; ticket?: unknown } | null;
  const action = body?.action, ticket = body?.ticket;
  const out = action === "start" ? await startCall(identity.ownerHash, ticket, deps)
    : action === "poll" ? await pollCall(identity.ownerHash, ticket, deps)
    : action === "hangup" ? await hangupCall(identity.ownerHash, ticket, deps)
    : null;
  if (!out) return NextResponse.json({ error: { code: "BAD_REQUEST", message: "요청을 읽지 못했어요." } }, { status: 400, headers: NO_STORE });
  if (!out.ok) return NextResponse.json({ error: { code: out.error, message: PHONE_FAILURE_LINES[out.error] } }, { status: out.error === "daily_limit" ? 429 : 409, headers: NO_STORE });
  if (action === "start") console.log("[talk-call]", JSON.stringify({ event: "start", vendor: deps.vendor.info.id }));
  return NextResponse.json(out, { headers: NO_STORE });
}
