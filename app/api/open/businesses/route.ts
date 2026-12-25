import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { listOpen, readOpen, writeOpen } from "../../../../lib/open/open-businesses";
import { openDeps } from "../../../../lib/open/open-server";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "no-store" } as const;

/*
 * 열린 사업(사람들이 올린 사업) — 스위치 OPEN_BUSINESSES_ENABLED 가 꺼져 있으면 모두 404. AI 를 부르지 않는다. 판단은 lib/open/open-businesses.ts.
 *   GET          목록 · GET ?id=  사업 하나와 고칠 점(로그인 전에도 본다)
 *   POST { op: "share" | "edit" | "close" | "suggest" | "mark", … }  로그인한 계정만
 * 규칙 시험: scripts/open-businesses.test.ts
 */
export async function GET(request: Request) {
  const limited = await enforceRateLimit("open-business-read", request, { limit: 120, windowMs: 60_000 });
  if (limited) return limited;
  const id = new URL(request.url).searchParams.get("id"), identity = await agentIdentity();
  const result = id === null ? await listOpen(identity, openDeps) : await readOpen(identity, id, openDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("open-business-write", request, { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const result = await writeOpen(await agentIdentity(), await readBoundedJson(request, 4_000).catch(() => null), openDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}
