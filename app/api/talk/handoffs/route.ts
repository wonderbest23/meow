import { NextResponse } from "next/server";
import { handoffBadge, publicHandoff } from "../../../../lib/handoff/handoffs";
import { handoffStoreServer } from "../../../../lib/handoff/server";
import { apiFail, featureGate, NO_STORE } from "../../../../lib/schedule/api";

export const runtime = "nodejs";

// 이름 붙은 큰 일 목록 · 결과 배지(lib/handoff/handoffs.ts · TALK_HANDOFF_ENABLED · 운영자만). 동작(시작 · 멈춤 · 결과 확인함)은 /api/talk/actions 한 길로
export async function GET() {
  const gate = await featureGate("handoff");
  if (!gate.ok) return gate.response;
  try {
    const entries = await handoffStoreServer().list(gate.identity.ownerHash);
    return NextResponse.json({ handoffs: entries.map(publicHandoff), badge: handoffBadge(entries) }, { headers: NO_STORE });
  } catch { return apiFail(503, "HANDOFF_UNAVAILABLE", "지금은 불러오지 못했어요."); }
}
