import { NextResponse } from "next/server";
import { talkCallFeatures } from "../../../../lib/talk/calls-server";
import { talkIdentity } from "../../../../lib/talk/server";

export const runtime = "nodejs";

/** 이 계정에게 음성 단추 · 전화 대행을 보일까(두 값) — AI 를 부르지 않는다. 꺼져 있거나 로그인 전이면 둘 다 false */
export async function GET() {
  const features = await talkCallFeatures(await talkIdentity());
  return NextResponse.json({ phone: features.phone, voice: features.voice, voiceCall: features.voiceCall, preview: features.preview }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
