import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { readVoiceTicket, signPayload } from "../../../../lib/phone/ticket";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { callMinutes } from "../../../../lib/talk/call-usage";
import { addCallMinutes, callFirstTime, countVoiceCall, talkCallFeatures, voiceSigningKey } from "../../../../lib/talk/calls-server";
import { talkIdentity } from "../../../../lib/talk/server";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const MAX_MS = 60 * 60_000;

/*
 * 음성 대화의 시작 · 끝 — 하루 상한(TALK_VOICE_DAILY_CALLS)과 통화 분(사용량)을 서버 시각으로 잰다. 말 한 마디는 /api/talk 로 간다(동의 · 하루 말 횟수 그대로).
 * 참고 앱 코드 사실(명세 05 1-2): 시작 POST api/call {call_id, kind} · 끝 DELETE api/call/{call_id}. 우리는 서명한 시작 표(VoiceTicket)로 같은 일을 한다(표 없음).
 * 문: 로그인 + 운영자 + TALK_VOICE_ENABLED. 음성 대화 화면(app/plan/talk/TalkVoiceCall.tsx — TALK_VOICE_CALL_ENABLED)이 시작 · 끝에 이 길을 쓴다.
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("talk-voice", request, { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const identity = await talkIdentity();
  const features = await talkCallFeatures(identity);
  const key = await voiceSigningKey();
  if (!identity || !features.voice || !key) return NextResponse.json({ error: { code: "NOT_FOUND", message: "찾을 수 없어요." } }, { status: 404, headers: NO_STORE });
  const body = (await readBoundedJson(request, 4_000).catch(() => null)) as { action?: unknown; ticket?: unknown } | null;
  const now = Date.now();
  if (body?.action === "start") {
    if (!(await countVoiceCall(identity.ownerHash))) return NextResponse.json({ error: { code: "daily_limit", message: "오늘 쓸 수 있는 음성 대화를 다 썼어요. 내일 다시 채워져요." } }, { status: 429, headers: NO_STORE });
    const id = `v${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
    return NextResponse.json({ callId: id, ticket: await signPayload({ v: 1, id, owner: identity.ownerHash, stage: "voice", startedAt: now, exp: now + MAX_MS }, key) }, { headers: NO_STORE });
  }
  if (body?.action === "end") {
    const ticket = await readVoiceTicket(body.ticket, key, now);
    if (!ticket || ticket.owner !== identity.ownerHash) return NextResponse.json({ error: { code: "bad_ticket", message: "이 음성 대화는 이미 끝났어요." } }, { status: 409, headers: NO_STORE });
    const minutes = callMinutes({ answeredAt: ticket.startedAt, endedAt: now });
    if (await callFirstTime("talk-voice-end", `${identity.ownerHash}:${ticket.id}`)) await addCallMinutes(identity.ownerHash, "voice", minutes).catch(() => undefined);
    return NextResponse.json({ ok: true, minutes }, { headers: NO_STORE });
  }
  return NextResponse.json({ error: { code: "BAD_REQUEST", message: "요청을 읽지 못했어요." } }, { status: 400, headers: NO_STORE });
}
