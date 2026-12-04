import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { broadcastNotice } from "../../../../lib/push/kinds-service";
import { pushJson, pushKindDeps } from "../../../../lib/push/app-server";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/* 운영자 공지 · 광고 보내기 — 운영자 계정만(그 밖은 없는 길), 1분에 2번까지. 광고는 동의한 계정의 기기에만. 규칙은 lib/push/kinds-service.ts */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("push-notice", request, { limit: 2, windowMs: 60_000 });
  if (limited) return limited;
  return pushJson(await broadcastNotice(await agentIdentity(), await readBoundedJson(request, 2_000).catch(() => null), pushKindDeps()));
}
