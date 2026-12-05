import { NextResponse } from "next/server";
import { agentDeps } from "../agent/remote/server";
import { talkGate, type TalkIdentity } from "../talk/gate";
import { talkIdentity } from "../talk/server";
import { scheduleEnabled, suggestEnabled } from "./config";
import { handoffEnabled } from "../handoff/handoffs";

/*
 * 예약 · 알림 · 제안 API 의 공통 문(app/api/talk/{actions, screen-data, offers, notification-settings}) — 대화 문(lib/talk/gate.ts)을 지나고 운영자일 때만.
 * 손님에게 대화를 열어도(TALK_OPEN_TO_ALL) 이 기능들은 운영자만(약관 검토 뒤에 연다 — 2026-12-04 사장님 결정). 스위치는 기능마다 부르는 쪽이 본다.
 */
export const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
export const apiFail = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status, headers: NO_STORE });
export type FeatureGate = { ok: true; identity: TalkIdentity; schedule: boolean; suggest: boolean; handoff: boolean } | { ok: false; response: NextResponse };

export async function featureGate(need: "schedule" | "suggest" | "handoff" | "any"): Promise<FeatureGate> {
  const gate = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!gate.ok) return { ok: false, response: apiFail(gate.status, gate.code, gate.message) };
  const schedule = scheduleEnabled(), suggest = suggestEnabled(), handoff = handoffEnabled();
  const open = need === "schedule" ? schedule : need === "suggest" ? suggest : need === "handoff" ? handoff : schedule || suggest || handoff;
  if (!gate.operator || !open) return { ok: false, response: apiFail(404, "TALK_FEATURE_CLOSED", "아직 준비 중이에요.") };
  return { ok: true, identity: gate.identity, schedule, suggest, handoff };
}
