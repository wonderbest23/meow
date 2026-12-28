import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { apiFail, NO_STORE } from "../../../../lib/schedule/api";
import { talkIdentity } from "../../../../lib/talk/server";
import { waitLimits } from "../../../../lib/wait/config";
import { stopWaitById, waitScreen, waitScreenGate } from "../../../../lib/wait/screen";
import { waitStoreServer } from "../../../../lib/wait/server";

export const runtime = "nodejs";

/*
 * 기다림 화면의 자료 — GET 목록 · 알림 줄, POST {op:"stop", id} 그만두기 하나. 문 TALK_WAIT_ENABLED(꺼져 있으면 404) + 로그인(401).
 * AI 를 부르지 않는다 · 맡긴 일 · 하루 장부를 쓰지 않는다(lib/wait/screen.ts).
 */
export async function GET() {
  const gate = waitScreenGate(await talkIdentity());
  if (!gate.ok) return apiFail(gate.status, gate.code, gate.message);
  try { return NextResponse.json(await waitScreen(waitStoreServer(), gate.identity.ownerHash, new Date()), { headers: NO_STORE }); }
  catch { return apiFail(503, "WAITS_UNAVAILABLE", "지금은 대기 중인 작업을 불러오지 못했어요. 잠시 후 다시 열어 주세요."); }
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const gate = waitScreenGate(await talkIdentity());
  if (!gate.ok) return apiFail(gate.status, gate.code, gate.message);
  const body = await readBoundedJson(request, 1_000).catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || body.op !== "stop" || typeof body.id !== "string") return apiFail(400, "WAIT_BAD_REQUEST", "할 수 없는 요청이에요.");
  if (body.op === "stop") {
    const store = waitStoreServer();
    const stopped = await stopWaitById({ store, now: () => new Date(), limits: waitLimits(process.env) }, gate.identity.ownerHash, body.id).catch(() => null);
    if (!stopped) return apiFail(503, "WAIT_NOT_SAVED", "지금은 그만두지 못했어요. 잠시 후 다시 눌러 주세요.");
    if (!stopped.ok) return apiFail(stopped.why === "busy" ? 409 : 404, stopped.why === "busy" ? "WAIT_BUSY" : "WAIT_NOT_FOUND", stopped.why === "busy" ? "지금 확인하는 중이에요. 잠시 후 다시 눌러 주세요." : "이미 끝났거나 없는 기다림이에요.");
  }
  return NextResponse.json(await waitScreen(waitStoreServer(), gate.identity.ownerHash, new Date()).catch(() => ({ waits: [], notices: [] })), { headers: NO_STORE });
}
