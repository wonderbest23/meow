import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../lib/http/bounded-json";
import { clientKey, enforceRateLimit } from "../../../lib/rate-limit";
import { submitReport } from "../../../lib/reports/reports";
import { reportDeps } from "../../../lib/reports/reports-server";

export const runtime = "nodejs";

/*
 * 신고 — POST { target: "friend" | "invite" | "homepage", ref, reason, memo? } (lib/reports/reports.ts). AI 를 부르지 않는다.
 * 사람 신고(friend · invite)는 로그인 + 친구 기능 문, 공개 홈페이지 신고는 로그인 전 손님도. 하루 한도는 계정(없으면 접속 주소)마다.
 * 어느 화면에 신고가 있어야 하는지: lib/reports/surfaces.ts · 규칙 시험 scripts/user-content-report.test.ts
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("content-report-burst", request, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readBoundedJson(request, 4_000).catch(() => null);
  const result = await submitReport(await agentIdentity(), body, reportDeps, clientKey(request));
  return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
