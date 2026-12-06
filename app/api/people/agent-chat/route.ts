import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { friendsDeps, NO_STORE } from "../../../../lib/people/friends-server";
import { peerAgentHandler } from "../../../../lib/people/peer-agent";

export const runtime = "nodejs";

/*
 * 친구의 AI 와 대화 — 자리만(lib/people/peer-agent.ts). 스위치 PEOPLE_AGENT_CHAT_ENABLED 가 꺼져 있으면 404, 켜도 지금은 501.
 * AI 를 부르지 않는다(켜는 PR 에서 AI 국외 이전 동의 표의 '막는 길'에 넣는다). 규칙 시험: scripts/people-friends.test.ts 마)
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const body = await readBoundedJson(request, 4_000).catch(() => null);
  const result = await peerAgentHandler(await agentIdentity(), body, friendsDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}
