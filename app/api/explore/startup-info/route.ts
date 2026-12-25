import { NextResponse } from "next/server";
import { agentDeps, agentIdentity } from "../../../../lib/agent/remote/server";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { startupInfoAvailable } from "../../../../lib/startup-info/config";
import { startupInfoBody, startupInfoSnapshot } from "../../../../lib/startup-info/service";
import { browseOpen, talkGate } from "../../../../lib/talk/gate";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

/*
 * 찾아보기 '창업 정보' 보기의 공고 목록 — 읽기 하나(GET). AI 를 부르지 않고 DB 도 쓰지 않는다(공공 API 결과를 받아 두고 바로 답한다 — lib/startup-info/service.ts).
 *   꺼져 있음(STARTUP_INFO_ENABLED 가 "1" 이 아니거나 열쇠 없음) → 200 { available: false } — 문보다 먼저(있는 줄도 모르게, 화면은 탭을 그리지 않는다)
 *   문은 찾아보기 화면과 같다(lib/talk/gate.ts) — 로그인 전에도 본다(browseOpen · 나라 공고는 누구에게나 같은 목록). 닫힌 계정은 그 상태 코드와 { available: false }
 *   켜져 있음 → { available: true, notices, fetchedAt, sources, sample } · 받지 못했으면 503 { available: true, error: "unavailable" }
 * 열쇠 · 공공 API 의 원 응답 · 오류 글은 싣지 않는다. 규칙 시험: scripts/startup-info.test.ts
 */
export async function GET(request: Request) {
  if (!startupInfoAvailable()) return NextResponse.json(startupInfoBody(null).body, { headers: NO_STORE });
  const limited = await enforceRateLimit("explore-startup-info", request, { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const gate = talkGate(await agentIdentity(), { isOperator: agentDeps.isOperator });
  if (!browseOpen(gate)) return NextResponse.json({ available: false }, { status: gate.ok ? 403 : gate.status, headers: NO_STORE });
  const { status, body } = startupInfoBody(await startupInfoSnapshot());
  return NextResponse.json(body, { status, headers: NO_STORE });
}
