import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../../../lib/agent/remote/server";
import { learnDeps } from "../../../../../../lib/staff-learn/server";
import { confirmLearn } from "../../../../../../lib/staff-learn/service";

export const runtime = "nodejs";

/* 초안 → 확정 — 사람이 [이대로 쓰기]를 누른 이 길에서만(대화 도구 · AI 가 부르는 길 없음). 확정해도 아직 실행하지 않는다(3단계) */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const result = await confirmLearn(await agentIdentity(), (await context.params).id, learnDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}
