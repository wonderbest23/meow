import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { NO_STORE, playGate } from "../../../../lib/play/api";
import { playStoreServer } from "../../../../lib/play/server";
import { addCall, playStatus, stallLine, updateStats } from "../../../../lib/play/stats";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";
// 통화가 끝났다 — 통화 초 · 영상 끊김 초(서버가 상한으로 자른다) → 통화 통계 · 젤리. AI 없음
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("play-call", request, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const gate = await playGate();
  if (!gate.ok) return gate.response;
  const body = await readBoundedJson(request, 500).catch(() => null) as { seconds?: unknown; stallSeconds?: unknown } | null;
  const now = new Date();
  const stats = await updateStats(playStoreServer(), gate.ownerHash, now, (current) => addCall(current, { seconds: body?.seconds, stallSeconds: body?.stallSeconds }, now));
  return NextResponse.json({ ...playStatus(stats, { dailyLimit: gate.dailyLimit, now }), stall_line: stallLine(stats.stallSeconds) }, { headers: NO_STORE });
}
