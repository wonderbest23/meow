import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../../lib/http/bounded-json";
import { enforceRateLimit } from "../../../../../lib/rate-limit";
import { STAFF_GRANT_COOKIE } from "../../../../../lib/staff-map/google-grant";
import { clearStaffGrantCookie, NO_STORE, staffMapDeps } from "../../../../../lib/staff-map/server";
import { scanHandler } from "../../../../../lib/staff-map/service";

export const runtime = "nodejs";

/*
 * 일 지도 훑기(POST) — 운영자 + 스위치(STAFF_MAP_ENABLED)일 때만, 아니면 404(lib/staff-map/service.ts 의 문).
 *   {}                    구글 '훑기 표'(봉인 쿠키)로 드라이브 · 메일을 읽기만 해서 지도를 만든다 → 끝나면 구글 열쇠를 돌려주고 표 쿠키를 지운다
 *   { fixture: "office" } 합성 미리보기에서만 시험 자료로
 * 답: { map } — 요약 · 개수 · 종류만(원문 · 주소 · 이름 없음). 서버에 저장하지 않는다. 규칙 시험: scripts/staff-map.test.ts
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("staff-map-scan-ip", request, { limit: 6, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readBoundedJson(request, 1_000).catch(() => null);
  const jar = await cookies();
  const result = await scanHandler(await agentIdentity(), body, jar.get(STAFF_GRANT_COOKIE)?.value, staffMapDeps);
  const response = NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  if (result.clearGrant) response.cookies.set(clearStaffGrantCookie());
  return response;
}
