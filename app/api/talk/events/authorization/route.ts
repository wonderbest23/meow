import { NextResponse } from "next/server";
import { agentDeps, crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../../lib/http/bounded-json";
import { enforceRateLimit } from "../../../../../lib/rate-limit";
import { talkGate } from "../../../../../lib/talk/gate";
import { STREAM_EXPIRES_S, talkEventsEnabled, validStreamId } from "../../../../../lib/talk/live-events";
import { talkIdentity } from "../../../../../lib/talk/server";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

// 실시간 통로 연장 — 만료 25초 전에 화면이 부른다(lib/talk/live-events.ts). 로그인한 운영자가 맞으면 같은 줄기 번호에 새 남은 초를 준다
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  if (!talkEventsEnabled(process.env)) return NextResponse.json({ error: { code: "TALK_EVENTS_OFF", message: "아직 준비 중이에요." } }, { status: 404, headers: NO_STORE });
  const checked = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!checked.ok || !checked.operator) return NextResponse.json({ error: { code: "TALK_EVENTS_OFF", message: "아직 준비 중이에요." } }, { status: checked.ok ? 403 : checked.status, headers: NO_STORE });
  const limited = await enforceRateLimit("talk-events-auth", request, { limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readBoundedJson(request, 1_000).catch(() => null) as { stream_id?: unknown } | null;
  if (!validStreamId(body?.stream_id)) return NextResponse.json({ error: { code: "TALK_EVENTS_BAD_STREAM", message: "줄기 번호가 맞지 않아요." } }, { status: 400, headers: NO_STORE });
  return NextResponse.json({ stream_id: body!.stream_id, expires_in: STREAM_EXPIRES_S }, { headers: NO_STORE });
}
