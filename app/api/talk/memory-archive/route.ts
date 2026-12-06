import { NextResponse } from "next/server";
import { agentDeps, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { completeJson } from "../../../../lib/llm/complete";
import { withUsageContext } from "../../../../lib/llm/usage-context";
import { checkRateLimit, enforceRateLimit } from "../../../../lib/rate-limit";
import { TALK_USAGE_KIND } from "../../../../lib/talk/config";
import { talkHistoryServer } from "../../../../lib/talk/history-server";
import { talkMemoryGate } from "../../../../lib/talk/memory";
import { archiveTalkMemory } from "../../../../lib/talk/memory-archive";
import { talkMemoryServer } from "../../../../lib/talk/memory-server";
import { talkIdentity, talkModelConfig } from "../../../../lib/talk/server";

export const runtime = "nodejs";
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const PLAN_ID = /^[^\s\u0000-\u001f]{1,120}$/;
const DAY_MS = 86_400_000;

/*
 * memory_archive_now — 대화 한 덩어리를 기억 하나로 정리한다(참고 앱: 매개변수 없음 · 대화 한 덩어리마다 저절로, 10 문서 12-2 실측).
 * 대화 화면을 떠날 때(화면이 숨겨질 때) 화면이 몸통 없이(또는 사업 번호만) 보낸다(app/plan/talk/talk-memory.tsx 의 useMemoryArchiveBeacon). 정리는 lib/talk/memory-archive.ts.
 * AI 를 부르는 길이라 동의표(lib/consent/ai-routes.ts)의 '막는 길'이다. 문: 기억이 꺼져 있거나 볼 수 있는 계정(운영자 또는 모두에게 열기 — gate.sees)이 아니면 404. 서버 대화 기록(TALK_HISTORY_ENABLED)이 꺼져 있으면 정리할 말이 없어 { status: "off" }.
 * 비용: 덩어리 하나에 AI 한 번(이미 정리한 덩어리 · 손님 말이 없는 덩어리는 부르지 않는다) · 계정당 하루 40번까지.
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("talk-memory-archive", request, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const gate = talkMemoryGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!gate.ok) return NextResponse.json({ error: { code: gate.code, message: gate.message } }, { status: gate.status, headers: NO_STORE });
  const memory = talkMemoryServer({ operator: gate.sees });
  const history = talkHistoryServer();
  if (!memory || !history) return NextResponse.json({ status: "off" }, { headers: NO_STORE });
  const config = talkModelConfig();
  if (!config) return NextResponse.json({ status: "off" }, { headers: NO_STORE });
  const body = await readBoundedJson(request, 2_000).catch(() => null) as { planId?: unknown } | null;
  const planId = typeof body?.planId === "string" && PLAN_ID.test(body.planId) ? body.planId : null;
  const ownerHash = gate.identity.ownerHash;
  const result = await archiveTalkMemory({
    memory,
    read: () => history.read(ownerHash, planId),
    complete: async (system, user) => {
      // 하루 상한은 AI 를 부를 때만 센다(이미 정리한 덩어리 · 빈 덩어리는 세지 않는다)
      const allowed = await checkRateLimit("talk-memory-archive-day", gate.identity.userId, { limit: 40, windowMs: DAY_MS });
      if (!allowed.ok) return null;
      return withUsageContext({ planId: planId ?? undefined, ownerHash }, () => completeJson(config, { system, user, maxOutputTokens: 1500, kind: TALK_USAGE_KIND, effort: "low", timeoutMs: 45_000 }));
    },
  }, ownerHash, planId).catch(() => ({ status: "failed" as const }));
  console.log("[talk-memory]", JSON.stringify({ event: "archive", status: result.status }));
  return NextResponse.json(result, { headers: NO_STORE });
}
