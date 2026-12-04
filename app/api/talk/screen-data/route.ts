import { NextResponse } from "next/server";
import { apiFail, featureGate, NO_STORE } from "../../../../lib/schedule/api";
import { noticeSettingsServer, scheduleStoreServer } from "../../../../lib/schedule/server";
import { scheduledAction, scheduledActionRun, scheduledActions } from "../../../../lib/schedule/service";
import { koreaDay } from "../../../../lib/schedule/rule";
import { publicOffer } from "../../../../lib/suggest/offers";
import { offerStoreServer } from "../../../../lib/suggest/server";

export const runtime = "nodejs";

/*
 * 화면 자료 — 참고 앱의 화면 자료 이름 그대로(명세 04 의 4절 · 3절):
 *   ?name=scheduled-actions                 → {active:[…], paused:[…]}
 *   ?name=scheduled-action&action=이름       → {action, runs}
 *   ?name=scheduled-action-run&action=이름&ts=시각 → {action, run}
 *   ?name=notification_settings             → {system_owned_actions}
 *   ?name=offers                            → 오늘 제안(만들지 않는다 — 만들기는 POST /api/talk/offers)
 * 읽기만 · AI 없음. 그 계정 것만.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const name = params.get("name") ?? "";
  const need = name === "offers" ? "suggest" : "schedule";
  const gate = await featureGate(need);
  if (!gate.ok) return gate.response;
  const owner = gate.identity.ownerHash;
  const json = (body: unknown) => NextResponse.json(body, { headers: NO_STORE });
  try {
    if (name === "scheduled-actions") return json(await scheduledActions(scheduleStoreServer(), owner));
    if (name === "scheduled-action") { const found = await scheduledAction(scheduleStoreServer(), owner, { name: params.get("action") ?? undefined, id: params.get("id") ?? undefined }); return found ? json(found) : apiFail(404, "SCHEDULE_NOT_FOUND", "그 예약을 찾지 못했어요."); }
    if (name === "scheduled-action-run") { const found = await scheduledActionRun(scheduleStoreServer(), owner, { name: params.get("action") ?? undefined, ts: params.get("ts") ?? undefined }); return found ? json(found) : apiFail(404, "SCHEDULE_RUN_NOT_FOUND", "그 실행 기록을 찾지 못했어요."); }
    if (name === "notification_settings") return json({ system_owned_actions: (await noticeSettingsServer().read(owner)).systemOwnedActions });
    if (name === "offers") return json({ offers: (await offerStoreServer().today(owner, koreaDay(new Date()))).map(publicOffer) });
    return apiFail(400, "SCREEN_DATA_UNKNOWN", "모르는 화면 자료예요.");
  } catch {
    return apiFail(503, "SCREEN_DATA_FAILED", "지금은 불러오지 못했어요.");
  }
}
