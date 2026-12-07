import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { LEARN_LIMITS } from "../../../../lib/staff-learn/config";
import { learnDeps } from "../../../../lib/staff-learn/server";
import { finishLearn, listLearn } from "../../../../lib/staff-learn/service";

export const runtime = "nodejs";

/*
 * 보여 주며 가르치기 — 스위치(STAFF_LEARN_ENABLED)가 꺼져 있으면 없는 길(404). 문 · 모양은 lib/staff-learn/service.ts (규칙 시험 scripts/staff-learn.test.ts)
 *   GET                 가르친 업무 목록(초안 · 확정)
 *   POST {runId, name}  끝난 보여 주기의 기록을 작업 서버에서 한 번 받아 코드가 초안으로 짓는다(AI 0번) → { playbook, cut }
 */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

export async function GET() {
  const result = await listLearn(await agentIdentity(), learnDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("staff-learn-finish", request, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readBoundedJson(request, LEARN_LIMITS.bodyBytes).catch(() => null);
  const result = await finishLearn(await agentIdentity(), body, learnDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}
