import { NextResponse } from "next/server";
import { agentDeps, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { normalizeAutonomy } from "../../../../lib/prefs/autonomy";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { runTalkAction } from "../../../../lib/schedule/actions";
import { apiFail, featureGate, NO_STORE } from "../../../../lib/schedule/api";
import { routeFor, scheduleStoreServer } from "../../../../lib/schedule/server";
import { offerStoreServer } from "../../../../lib/suggest/server";
import { handoffStoreServer } from "../../../../lib/handoff/server";
import { HANDOFF_START } from "../../../../lib/handoff/handoffs";
import { agentRemoteAvailable, startAgentRun, stopAgentRun } from "../../../../lib/agent/remote/service";

export const runtime = "nodejs";

/*
 * 화면의 동작 한 길 — 예약 확정 · 멈춤 · 지우기(참고 앱 create/toggle/delete_scheduled_action) · 제안 받기 · 좋아요 · 거절 · 되돌리기 · 봄.
 * AI 를 부르지 않는다(lib/consent/ai-routes.ts 의 '막지 않는 길'). 확정은 이 길에서만 — AI 도구로는 못 한다. 규칙: lib/schedule/actions.ts
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("talk-actions", request, { limit: 60, windowMs: 60_000, message: "잠시 후 다시 눌러 주세요." });
  if (limited) return limited;
  const gate = await featureGate("any");
  if (!gate.ok) return gate.response;
  const body = await readBoundedJson(request, 8_000).catch(() => null);
  try {
    const result = await runTalkAction(body, {
      ownerHash: gate.identity.ownerHash, now: new Date(), scheduleOn: gate.schedule, suggestOn: gate.suggest,
      // 이름 붙은 큰 일 — 서버 브라우저를 쓸 수 있으면 목표 한 문장으로 일 카드와 같은 작업을 시작 · 멈춤(같은 문 · 하루 상한)
      handoffOn: gate.handoff, handoff: () => ({ store: handoffStoreServer(), ...(agentRemoteAvailable(gate.identity, agentDeps) ? { startRun: async (goal: string) => { const result = await startAgentRun(gate.identity, { goal, startUrl: HANDOFF_START }, agentDeps); return "runId" in result.body ? { ok: true as const, runId: result.body.runId } : { ok: false as const, message: result.body.error.message }; }, stopRun: async (runId: string) => { await stopAgentRun(gate.identity, runId, agentDeps); } } : {}) }),
      schedules: scheduleStoreServer, offers: offerStoreServer,
      confirmInput: async () => ({ autonomy: normalizeAutonomy(await agentDeps.readAutonomy?.(gate.identity.ownerHash).catch(() => null)), route: await routeFor(gate.identity) }),
    });
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  } catch {
    return apiFail(503, "ACTION_FAILED", "지금은 하지 못했어요. 잠시 후 다시 눌러 주세요.");
  }
}
