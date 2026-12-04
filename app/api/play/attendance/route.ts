import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { NO_STORE, playGate } from "../../../../lib/play/api";
import { playStoreServer } from "../../../../lib/play/server";
import { attend, emptyStats, playStatus } from "../../../../lib/play/stats";

export const runtime = "nodejs";
// 출석 — 하루 한 번 보상(lib/play/stats.ts attend). AI 없음
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const gate = await playGate();
  if (!gate.ok) return gate.response;
  const now = new Date(), store = playStoreServer();
  const result = attend((await store.get(gate.ownerHash)) ?? emptyStats(gate.ownerHash, now), now);
  if (result.rewarded) await store.save(result.stats);
  return NextResponse.json({ rewarded: result.rewarded, ...playStatus(result.stats, { dailyLimit: gate.dailyLimit, now }) }, { headers: NO_STORE });
}
