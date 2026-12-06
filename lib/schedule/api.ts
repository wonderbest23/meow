import { NextResponse } from "next/server";
import { agentDeps } from "../agent/remote/server";
import { talkGate, type TalkIdentity } from "../talk/gate";
import { talkIdentity } from "../talk/server";
import { scheduleFor, suggestEnabled } from "./config";
import { handoffEnabled } from "../handoff/handoffs";

/*
 * 예약 · 알림 · 제안 API 의 공통 문(app/api/talk/{actions, screen-data, offers, notification-settings}) — 대화 문(lib/talk/gate.ts)을 지난 뒤 기능마다.
 * 예약은 scheduleFor(운영자이거나 TALK_SCHEDULE_OPEN_TO_ALL — 2026-12-06 사장님 "그냥 다 열어"). 먼저 하는 제안 · 넘겨받기는 그대로 운영자만.
 */
export const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
export const apiFail = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status, headers: NO_STORE });
export type FeatureGate = { ok: true; identity: TalkIdentity; schedule: boolean; suggest: boolean; handoff: boolean } | { ok: false; response: NextResponse };

export async function featureGate(need: "schedule" | "suggest" | "handoff" | "any"): Promise<FeatureGate> {
  const gate = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!gate.ok) return { ok: false, response: apiFail(gate.status, gate.code, gate.message) };
  const schedule = scheduleFor(gate.operator), suggest = gate.operator && suggestEnabled(), handoff = gate.operator && handoffEnabled();
  const open = need === "schedule" ? schedule : need === "suggest" ? suggest : need === "handoff" ? handoff : schedule || suggest || handoff;
  if (!open) return { ok: false, response: apiFail(404, "TALK_FEATURE_CLOSED", "아직 준비 중이에요.") };
  return { ok: true, identity: gate.identity, schedule, suggest, handoff };
}
