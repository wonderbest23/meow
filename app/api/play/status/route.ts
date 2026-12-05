import { NextResponse } from "next/server";
import { NO_STORE, playGate } from "../../../../lib/play/api";
import { playStoreServer } from "../../../../lib/play/server";
import { emptyStats, playStatus } from "../../../../lib/play/stats";

export const runtime = "nodejs";
// 참고 앱 usage/status 모양(energy_pct · jelly · level · xp · 통화 통계) — lib/play/stats.ts. AI 없음
export async function GET() {
  const gate = await playGate();
  if (!gate.ok) return gate.response;
  const now = new Date();
  const stats = (await playStoreServer().get(gate.ownerHash).catch(() => null)) ?? emptyStats(gate.ownerHash, now);
  return NextResponse.json(playStatus(stats, { dailyLimit: gate.dailyLimit, now }), { headers: NO_STORE });
}
