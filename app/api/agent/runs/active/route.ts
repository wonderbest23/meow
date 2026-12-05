import { NextResponse } from "next/server";
import { activeRuns } from "../../../../../lib/agent/remote/active-runs";
import { agentDeps, agentIdentity } from "../../../../../lib/agent/remote/server";

export const runtime = "nodejs";

// 진행 중 작업 목록(GET) — 화면이 알림을 맞출 때(lib/agent/remote/active-runs.ts). AI 없음
export async function GET() {
  const result = await activeRuns(await agentIdentity(), agentDeps);
  return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
