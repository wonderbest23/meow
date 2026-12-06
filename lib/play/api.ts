import { NextResponse } from "next/server";
import { agentDeps } from "../agent/remote/server";
import { accountLimit } from "../account-limits";
import { talkIdentity } from "../talk/server";
import { playStatsEnabled } from "./stats";
import { seesOperatorFeatures } from "../landing/editor-preview";

/* 놀이 요소 API 의 공통 문 — 스위치 PLAY_STATS_ENABLED + 로그인 + 운영자. 아니면 404(있는 줄도 모르게) */
export const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
export async function playGate(): Promise<{ ok: true; ownerHash: string; dailyLimit: number } | { ok: false; response: NextResponse }> {
  const off = { ok: false as const, response: NextResponse.json({ error: { code: "PLAY_CLOSED", message: "아직 준비 중이에요." } }, { status: 404, headers: NO_STORE }) };
  if (!playStatsEnabled()) return off;
  const who = await talkIdentity();
  if (!who || !seesOperatorFeatures(who)) return off;
  // 하루 말 수 한도는 진짜 운영자만 운영자 몫(모두에게 열기로 열린 손님은 손님 한도) — 계정 한도 표(lib/account-limits.ts)
  return { ok: true, ownerHash: who.ownerHash, dailyLimit: accountLimit("talk-turns", agentDeps.isOperator(who.email)) };
}
