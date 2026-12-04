import { NextResponse } from "next/server";
import { agentDeps } from "../agent/remote/server";
import { talkTurnLimitFor } from "../talk/config";
import { talkIdentity } from "../talk/server";
import { playStatsEnabled } from "./stats";

/* 놀이 요소 API 의 공통 문 — 스위치 PLAY_STATS_ENABLED + 로그인 + 운영자. 아니면 404(있는 줄도 모르게) */
export const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
export async function playGate(): Promise<{ ok: true; ownerHash: string; dailyLimit: number } | { ok: false; response: NextResponse }> {
  const off = { ok: false as const, response: NextResponse.json({ error: { code: "PLAY_CLOSED", message: "아직 준비 중이에요." } }, { status: 404, headers: NO_STORE }) };
  if (!playStatsEnabled()) return off;
  const who = await talkIdentity();
  if (!who || !agentDeps.isOperator(who.email)) return off;
  return { ok: true, ownerHash: who.ownerHash, dailyLimit: talkTurnLimitFor(true) };
}
