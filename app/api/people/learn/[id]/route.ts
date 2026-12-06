import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { learnDeps } from "../../../../../lib/staff-learn/server";
import { readLearn, removeLearn } from "../../../../../lib/staff-learn/service";

export const runtime = "nodejs";

/* 가르친 업무 하나 — GET 읽기 · DELETE 지우기. 남의 번호는 없는 것과 같이 404(lib/staff-learn/service.ts) */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const result = await readLearn(await agentIdentity(), (await context.params).id, learnDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const result = await removeLearn(await agentIdentity(), (await context.params).id, learnDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}
