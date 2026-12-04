import { NextResponse } from "next/server";
import { agentIdentity, agentJson, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { connectDeps, NO_STORE, pendingCookie } from "../../../../lib/connect/server";
import { listMcp, startConnect } from "../../../../lib/connect/service";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 앱에 허락받은 연결(MCP) — 운영자 계정 + 스위치 + 연결 열쇠가 있을 때만. 아니면 404(lib/connect/service.ts 의 문).
 *   GET   내 연결 · 목록 서버(열쇠 · 주소 · 클라이언트 번호 없이)
 *   POST  { catalogId } 또는 { url }(운영자 · MCP_CUSTOM_URL=operator) → { authorizeUrl } + 봉인한 진행 쪽지 쿠키(돌아오는 길에만)
 * AI 를 부르지 않는다. 규칙 시험: scripts/connect-mcp.test.ts
 */
export async function GET() {
  return agentJson(await listMcp(await agentIdentity(), connectDeps));
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("connect-mcp-start", request, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readBoundedJson(request, 2_000).catch(() => null);
  const result = await startConnect(await agentIdentity(), body, connectDeps);
  const response = NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  if (result.status === 200 && result.pendingCookie) response.cookies.set(pendingCookie(result.pendingCookie));
  return response;
}
