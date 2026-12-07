import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { readVoiceTicket, signPayload } from "../../../../lib/phone/ticket";
import { checkRateLimit, enforceRateLimit } from "../../../../lib/rate-limit";
import { callMinutes } from "../../../../lib/talk/call-usage";
import { addCallMinutes, callFirstTime, countVoiceCall, talkCallFeatures, voiceSigningKey } from "../../../../lib/talk/calls-server";
import { talkIdentity } from "../../../../lib/talk/server";
import { voiceVendorAction, voiceVendorsReady } from "../../../../lib/voice/vendor-server";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const MAX_MS = 60 * 60_000;

/*
 * 음성 대화의 시작 · 끝 · 업체 길 — 하루 상한(TALK_VOICE_DAILY_CALLS)과 통화 분(사용량)을 서버 시각으로 잰다. 말 한 마디는 /api/talk 로 간다(동의 · 하루 말 횟수 그대로).
 * 참고 앱 코드 사실(명세 05 1-2): 시작 POST api/call {call_id, kind} · 끝 DELETE api/call/{call_id}. 우리는 서명한 시작 표(VoiceTicket)로 같은 일을 한다(표 없음).
 * 문: 로그인 + 운영자 + TALK_VOICE_ENABLED — 모든 action 이 같은 문을 지난다. 음성 대화 화면(app/plan/talk/TalkVoiceCall.tsx — TALK_VOICE_CALL_ENABLED)이 쓴다.
 * 업체 길(listen · speak — lib/voice/vendor-server.ts): 시작 표가 있어야 한다(= 하루 통화 수 한 칸을 이미 쓴 통화) · 업체 세 자리가 준비돼 있어야 한다.
 *   시작 답의 vendor: true — 업체 길이 켜져 있다는 표시(없으면 화면은 지금처럼 브라우저 음성으로 돈다). 열쇠 · 짧은 열쇠는 기록에 남기지 않는다.
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const body = (await readBoundedJson(request, 4_000).catch(() => null)) as { action?: unknown; ticket?: unknown; text?: unknown } | null;
  // 말소리는 문장마다 한 번이라 따로 센다(시작 · 끝 · 받아쓰기 열쇠는 1분 30번 그대로)
  const limited = body?.action === "speak"
    ? await enforceRateLimit("talk-voice-speak", request, { limit: 120, windowMs: 60_000 })
    : await enforceRateLimit("talk-voice", request, { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const identity = await talkIdentity();
  const features = await talkCallFeatures(identity);
  const key = await voiceSigningKey();
  if (!identity || !features.voice || !key) return NextResponse.json({ error: { code: "NOT_FOUND", message: "찾을 수 없어요." } }, { status: 404, headers: NO_STORE });
  const now = Date.now();
  if (body?.action === "start") {
    if (!(await countVoiceCall(identity.ownerHash))) return NextResponse.json({ error: { code: "daily_limit", message: "오늘 쓸 수 있는 음성 대화를 다 썼어요. 내일 다시 채워져요." } }, { status: 429, headers: NO_STORE });
    const id = `v${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
    const vendor = !features.preview && voiceVendorsReady(process.env);
    return NextResponse.json({ callId: id, ticket: await signPayload({ v: 1, id, owner: identity.ownerHash, stage: "voice", startedAt: now, exp: now + MAX_MS }, key), ...(vendor ? { vendor: true } : {}) }, { headers: NO_STORE });
  }
  if (body?.action === "end" || body?.action === "listen" || body?.action === "speak") {
    const ticket = await readVoiceTicket(body.ticket, key, now);
    if (!ticket || ticket.owner !== identity.ownerHash) return NextResponse.json({ error: { code: "bad_ticket", message: "이 음성 대화는 이미 끝났어요." } }, { status: 409, headers: NO_STORE });
    if (body.action !== "end") {
      if (features.preview) return NextResponse.json({ error: { code: "voice_off", message: "음성 대화는 아직 준비 중이에요." } }, { status: 404, headers: NO_STORE });
      const result = await voiceVendorAction(body.action, { callId: ticket.id, owner: ticket.owner, expiresAt: ticket.exp, text: body.text, signal: request.signal }, {
        env: process.env, now: () => Date.now(),
        allow: async (action, callKey, limit) => (await checkRateLimit(`talk-voice-${action}-call`, callKey, { limit, windowMs: MAX_MS })).ok,
      });
      return result instanceof Response ? result : new Response(result, { headers: { ...NO_STORE, "Content-Type": "audio/mpeg" } });
    }
    const minutes = callMinutes({ answeredAt: ticket.startedAt, endedAt: now });
    if (await callFirstTime("talk-voice-end", `${identity.ownerHash}:${ticket.id}`)) await addCallMinutes(identity.ownerHash, "voice", minutes).catch(() => undefined);
    return NextResponse.json({ ok: true, minutes }, { headers: NO_STORE });
  }
  return NextResponse.json({ error: { code: "BAD_REQUEST", message: "요청을 읽지 못했어요." } }, { status: 400, headers: NO_STORE });
}
