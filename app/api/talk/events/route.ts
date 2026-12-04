import { NextResponse } from "next/server";
import { agentDeps } from "../../../../lib/agent/remote/server";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { talkGate } from "../../../../lib/talk/gate";
import { talkHistoryServer } from "../../../../lib/talk/history-server";
import { newStreamId, parseRooms, RoomWatcher, roomsRev, SSE_PING, sseChunk, STREAM_EXPIRES_S, talkEventsEnabled } from "../../../../lib/talk/live-events";
import { talkIdentity } from "../../../../lib/talk/server";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const OFF = () => NextResponse.json({ error: { code: "TALK_EVENTS_OFF", message: "아직 준비 중이에요." } }, { status: 404, headers: NO_STORE });

/*
 * 늘 열린 실시간 통로(SSE) — 사건 모양 · 주기 · 만료는 lib/talk/live-events.ts. 스위치 TALK_EVENTS_ENABLED(기본 꺼짐) + 운영자 + 서버 대화 기록.
 * AI 를 부르지 않는다. 이미 서버 기록에 적힌 것만 읽어 보낸다. 규칙 시험: scripts/talk-live-events.test.ts
 */
export async function GET(request: Request) {
  const env = process.env;
  if (!talkEventsEnabled(env)) return OFF();
  const checked = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!checked.ok || !checked.operator) return OFF();
  const history = talkHistoryServer();
  if (!history) return OFF();
  const limited = await enforceRateLimit("talk-events", request, { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const url = new URL(request.url);
  const rooms = parseRooms(url.searchParams.get("rooms"), url.searchParams.get("after"));
  if (!rooms.length) return NextResponse.json({ error: { code: "TALK_EVENTS_NO_ROOM", message: "볼 대화가 없어요." } }, { status: 400, headers: NO_STORE });
  const ownerHash = checked.identity.ownerHash;
  const watcher = new RoomWatcher(rooms, (key, after) => history.tail(ownerHash, key, after));
  const stopAt = Date.now() + STREAM_EXPIRES_S * 1000;
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => { try { controller.enqueue(encoder.encode(text)); return true; } catch { return false; } };
      send(sseChunk({ event: "stream", data: { stream_id: newStreamId(), expires_in: STREAM_EXPIRES_S } }));
      send(sseChunk({ event: "sync", data: { v: 1, rev: roomsRev(rooms.map((room) => room.key)) } }));
      // 붙은 직후 한 번 — 화면이 준 번호 뒤로 빠진 것이 있으면 곧바로 알린다
      while (!request.signal.aborted && Date.now() < stopAt) {
        for (const item of await watcher.tick()) if (!send(sseChunk(item))) return;
        if (!send(SSE_PING)) return;
        await new Promise<void>((resolve) => { const timer = setTimeout(resolve, watcher.nextDelay); request.signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true }); });
      }
      try { controller.close(); } catch { /* 이미 닫힘 */ }
    },
  });
  return new Response(body, { headers: { ...NO_STORE, "content-type": "text/event-stream; charset=utf-8", connection: "keep-alive", "x-accel-buffering": "no" } });
}
